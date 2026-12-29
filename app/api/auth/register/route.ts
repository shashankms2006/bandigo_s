import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  attachDeviceCookie,
  attachLangCookie,
  attachSessionCookie,
  clearOtpVerifiedCookie,
  clearReverifyCookie,
  DEVICE_COOKIE_NAME,
  LANG_COOKIE_NAME,
  OTP_VERIFIED_COOKIE_NAME,
  signDeviceToken,
  signSessionToken,
  verifyDeviceToken,
  verifyOtpVerifiedToken,
} from '@/lib/cookies';
import { hashPassword } from '@/lib/password';
import { upsertTrustedDevice } from '@/lib/trusted-device';
import { generateUniqueTruckCode } from '@/lib/truck-code';
import { normalizeTruckCode, normalizeTruckName, registerSchema } from '@/lib/validation';
import { ROLE_DESTINATIONS, type LangCode } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const otpCookie = request.cookies.get(OTP_VERIFIED_COOKIE_NAME)?.value;
    const otpVerified = otpCookie ? await verifyOtpVerifiedToken(otpCookie) : null;

    if (!otpVerified || otpVerified.purpose !== 'signup') {
      return NextResponse.json(
        { error: 'Please verify your mobile number with OTP first.' },
        { status: 401 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration details.' },
        { status: 400 }
      );
    }

    const { role, name, password, truckName, truckCode, rememberMe, preferredLanguage } =
      parsed.data;
    const langCookie = request.cookies.get(LANG_COOKIE_NAME)?.value;
    const resolvedLang: LangCode =
      preferredLanguage ||
      (langCookie === 'te' || langCookie === 'kn' || langCookie === 'hi' || langCookie === 'ta'
        ? langCookie
        : 'en');

    const db = getAdminDb();
    const phone = otpVerified.phone;
    const now = Date.now();
    const passwordHash = await hashPassword(password);

    // Check existing user by unique phone
    const existingSnap = await db
      .collection('users')
      .where('phone', '==', phone)
      .limit(1)
      .get();

    const existingDoc = existingSnap.empty ? null : existingSnap.docs[0];
    const existingData = existingDoc?.data();

    // Only allow claiming an existing record if it was pre-invited by an owner (no passwordHash yet)
    if (existingData && existingData.passwordHash) {
      return NextResponse.json(
        {
          error: 'This number already has an account. Sign in instead.',
          code: 'account_exists',
        },
        { status: 409 }
      );
    }

    // 1. Customer self-registration
    if (role === 'customer') {
      if (existingData) {
        return NextResponse.json(
          {
            error: 'This number already has an account. Sign in instead.',
            code: 'account_exists',
          },
          { status: 409 }
        );
      }

      const userRef = db.collection('users').doc();
      await userRef.set({
        phone,
        name,
        role: 'customer',
        passwordHash,
        truckId: null,
        status: 'active',
        preferredLanguage: resolvedLang,
        createdAt: now,
        lastLoginAt: now,
        failedLoginAttempts: 0,
        lockedUntil: null,
      });

      const existingDeviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
      const existingDevice = existingDeviceToken
        ? await verifyDeviceToken(existingDeviceToken)
        : null;
      const shouldRemember = rememberMe !== false;

      const sessionPayload = {
        userId: userRef.id,
        role: 'customer' as const,
        truckId: null,
        name,
        preferredLanguage: resolvedLang,
        rememberMe: shouldRemember,
      };

      const sessionToken = await signSessionToken(sessionPayload);
      let deviceToken: string | null = null;
      if (shouldRemember) {
        const upserted = await upsertTrustedDevice({
          db,
          request,
          existingDeviceId: existingDevice?.deviceId,
          userId: userRef.id,
          userName: name,
          role: 'customer',
          truckId: null,
          kind: 'customer',
        });
        deviceToken = await signDeviceToken({
          deviceId: upserted.deviceId,
          kind: 'customer',
          userId: userRef.id,
          role: 'customer',
          name,
          truckId: null,
        });
      }

      const response = NextResponse.json(
        {
          ok: true,
          redirectTo: ROLE_DESTINATIONS.customer,
          user: { id: userRef.id, name, role: 'customer', truckId: null },
        },
        { status: 201 }
      );

      clearOtpVerifiedCookie(response);
      clearReverifyCookie(response);
      attachSessionCookie(response, sessionToken, {
        role: 'customer',
        rememberMe: shouldRemember,
      });
      if (deviceToken) {
        attachDeviceCookie(response, deviceToken, 'customer');
      }
      attachLangCookie(response, resolvedLang);
      return response;
    }

    // 2. Owner / All-in-One self-registration (creates truck + user)
    if (role === 'owner' || role === 'all_in_one') {
      if (existingData) {
        return NextResponse.json(
          {
            error: 'This number already has an account. Sign in instead.',
            code: 'account_exists',
          },
          { status: 409 }
        );
      }

      const cleanedTruckName = normalizeTruckName(truckName!);
      const newTruckCode = await generateUniqueTruckCode(db);
      const truckRef = db.collection('trucks').doc();
      const userRef = db.collection('users').doc();

      await db.runTransaction(async (tx) => {
        tx.set(truckRef, {
          name: cleanedTruckName,
          truckCode: newTruckCode,
          ownerId: userRef.id,
          isOnline: false,
          createdAt: now,
        });

        tx.set(userRef, {
          phone,
          name,
          role,
          passwordHash,
          truckId: truckRef.id,
          status: 'active',
          preferredLanguage: resolvedLang,
          createdAt: now,
          lastLoginAt: now,
          failedLoginAttempts: 0,
          lockedUntil: null,
        });
      });

      const existingDeviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
      const existingDevice = existingDeviceToken
        ? await verifyDeviceToken(existingDeviceToken)
        : null;

      const sessionPayload = {
        userId: userRef.id,
        role,
        truckId: truckRef.id,
        name,
        preferredLanguage: resolvedLang,
      };

      const [sessionToken, upserted] = await Promise.all([
        signSessionToken(sessionPayload),
        upsertTrustedDevice({
          db,
          request,
          existingDeviceId: existingDevice?.deviceId,
          userId: userRef.id,
          userName: name,
          role,
          truckId: truckRef.id,
          kind: 'staff',
        }),
      ]);

      const deviceToken = await signDeviceToken({
        deviceId: upserted.deviceId,
        kind: upserted.kind,
        userId: userRef.id,
        role,
        name,
        truckId: truckRef.id,
      });

      const response = NextResponse.json(
        {
          ok: true,
          needsPinSetup: upserted.needsPinSetup,
          redirectTo: ROLE_DESTINATIONS[role],
          user: { id: userRef.id, name, role, truckId: truckRef.id },
          truck: { id: truckRef.id, name: cleanedTruckName, truckCode: newTruckCode },
        },
        { status: 201 }
      );

      clearOtpVerifiedCookie(response);
      clearReverifyCookie(response);
      attachSessionCookie(response, sessionToken, { role });
      attachDeviceCookie(response, deviceToken, upserted.kind);
      attachLangCookie(response, resolvedLang);
      return response;
    }

    // 3. Cashier / Cook registration (validates truckCode; auto-approves if pre-invited by owner)
    const normalizedCode = normalizeTruckCode(truckCode!);
    const truckSnap = await db
      .collection('trucks')
      .where('truckCode', '==', normalizedCode)
      .limit(1)
      .get();

    if (truckSnap.empty) {
      return NextResponse.json(
        { error: 'No truck found with that code. Ask your owner for the exact truck code.' },
        { status: 404 }
      );
    }

    const truckDoc = truckSnap.docs[0];
    const truckId = truckDoc.id;

    // Check if owner already pre-added this phone under this role and truck
    const isPreApprovedInvite =
      existingDoc !== null &&
      existingData !== undefined &&
      existingData.invitedByOwner === true &&
      existingData.role === role &&
      existingData.truckId === truckId &&
      existingData.status !== 'disabled';

    if (existingDoc && !isPreApprovedInvite) {
      return NextResponse.json(
        {
          error: 'This number already has an account. Sign in instead.',
          code: 'account_exists',
        },
        { status: 409 }
      );
    }

    if (isPreApprovedInvite && existingDoc) {
      await existingDoc.ref.update({
        name,
        passwordHash,
        status: 'active',
        preferredLanguage: resolvedLang,
        lastLoginAt: now,
        failedLoginAttempts: 0,
        lockedUntil: null,
        invitedByOwner: false,
      });

      await db.collection('joinRequests').add({
        userId: existingDoc.id,
        truckId,
        role,
        status: 'approved',
        createdAt: now,
        updatedAt: now,
      });

      const existingDeviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
      const existingDevice = existingDeviceToken
        ? await verifyDeviceToken(existingDeviceToken)
        : null;

      const sessionPayload = {
        userId: existingDoc.id,
        role,
        truckId,
        name,
        preferredLanguage: resolvedLang,
      };

      const [sessionToken, upserted] = await Promise.all([
        signSessionToken(sessionPayload),
        upsertTrustedDevice({
          db,
          request,
          existingDeviceId: existingDevice?.deviceId,
          userId: existingDoc.id,
          userName: name,
          role,
          truckId,
          kind: 'staff',
        }),
      ]);

      const deviceToken = await signDeviceToken({
        deviceId: upserted.deviceId,
        kind: upserted.kind,
        userId: existingDoc.id,
        role,
        name,
        truckId,
      });

      const response = NextResponse.json(
        {
          ok: true,
          pendingApproval: false,
          needsPinSetup: upserted.needsPinSetup,
          redirectTo: ROLE_DESTINATIONS[role],
          user: { id: existingDoc.id, name, role, truckId },
        },
        { status: 201 }
      );

      clearOtpVerifiedCookie(response);
      clearReverifyCookie(response);
      attachSessionCookie(response, sessionToken, { role });
      attachDeviceCookie(response, deviceToken, upserted.kind);
      attachLangCookie(response, resolvedLang);
      return response;
    }

    // Create pending staff user + pending joinRequest
    const userRef = db.collection('users').doc();
    const joinReqRef = db.collection('joinRequests').doc();

    await db.runTransaction(async (tx) => {
      tx.set(userRef, {
        phone,
        name,
        role,
        passwordHash,
        truckId,
        status: 'pending',
        preferredLanguage: resolvedLang,
        createdAt: now,
        lastLoginAt: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
      });

      tx.set(joinReqRef, {
        userId: userRef.id,
        truckId,
        role,
        status: 'pending',
        createdAt: now,
      });
    });

    const response = NextResponse.json(
      {
        ok: true,
        pendingApproval: true,
        redirectTo: '/pending',
      },
      { status: 201 }
    );

    clearOtpVerifiedCookie(response);
    attachLangCookie(response, resolvedLang);
    return response;
  } catch (error) {
    console.error('register error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Unable to create your account. Please try again.' },
      { status: 500 }
    );
  }
}
