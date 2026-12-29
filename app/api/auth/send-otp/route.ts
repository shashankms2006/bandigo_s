import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { computeOtpHmac, generateSixDigitOtp } from '@/lib/otp';
import { getClientIp, hashIpForKey } from '@/lib/rate-limit';
import { getSmsProvider } from '@/lib/sms-provider';
import { sendOtpSchema } from '@/lib/validation';

export const runtime = 'nodejs';

const COOLDOWN_MS = 30 * 1000; // 30 seconds between sends per phone
const HOUR_MS = 60 * 60 * 1000;
const MAX_PER_PHONE_PER_HOUR = 5;
const MAX_PER_IP_PER_HOUR = 20;
const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const DEFAULT_DAILY_CAP = 200;

function getDailyCap(): number {
  const parsed = Number.parseInt(process.env.OTP_DAILY_CAP || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DAILY_CAP;
}

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = sendOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid phone number.' },
        { status: 400 }
      );
    }

    const { phone: normalizedPhone, purpose } = parsed.data;
    const db = getAdminDb();

    const userSnap = await db
      .collection('users')
      .where('phone', '==', normalizedPhone)
      .limit(1)
      .get();

    if ((purpose === 'signup' || purpose === 'phone_change') && !userSnap.empty) {
      const existingData = userSnap.docs[0].data();
      // Only allow signup OTP if this is an unclaimed owner-invited staff record (no passwordHash yet)
      const isUnclaimedInvite =
        purpose === 'signup' &&
        !existingData.passwordHash &&
        existingData.invitedByOwner === true;

      if (!isUnclaimedInvite) {
        return NextResponse.json(
          {
            error: 'This number already has an account. Sign in instead.',
            code: 'account_exists',
          },
          { status: 409 }
        );
      }
    }

    if (purpose === 'reset' && userSnap.empty) {
      return NextResponse.json(
        { error: 'Unable to send reset code. Check your phone number.' },
        { status: 404 }
      );
    }

    const now = Date.now();
    const hourAgo = now - HOUR_MS;
    const dateKey = new Date(now).toISOString().slice(0, 10);
    const dailyCap = getDailyCap();

    const phoneRateRef = db.collection('otpRateLimits').doc(`phone_${normalizedPhone}`);
    const ipRateRef = db
      .collection('otpRateLimits')
      .doc(`ip_${hashIpForKey(getClientIp(request))}`);
    const dailyCapRef = db.collection('otpRateLimits').doc(`daily_${dateKey}`);

    const rateResult = await db.runTransaction(async (tx) => {
      const [phoneDoc, ipDoc, dailyDoc] = await Promise.all([
        tx.get(phoneRateRef),
        tx.get(ipRateRef),
        tx.get(dailyCapRef),
      ]);

      const dailyCount = dailyDoc.exists ? Number(dailyDoc.data()?.count || 0) : 0;
      if (dailyCount >= dailyCap) {
        return {
          allowed: false as const,
          status: 503,
          dailyCapReached: true,
          dailyCount,
          error: 'Sign-in is temporarily unavailable. Please try again later.',
        };
      }

      const phoneData = phoneDoc.exists ? phoneDoc.data()! : {};
      const lastSentAt = typeof phoneData.lastSentAt === 'number' ? phoneData.lastSentAt : 0;
      const phoneSends = Array.isArray(phoneData.sentTimestamps)
        ? (phoneData.sentTimestamps as number[]).filter((ts) => ts > hourAgo)
        : [];

      const cooldownRemainingMs = COOLDOWN_MS - (now - lastSentAt);
      if (lastSentAt > 0 && cooldownRemainingMs > 0) {
        const waitSeconds = Math.max(1, Math.ceil(cooldownRemainingMs / 1000));
        return {
          allowed: false as const,
          status: 429,
          error: `Please wait ${waitSeconds} seconds before requesting another code.`,
          retryAfterSeconds: waitSeconds,
        };
      }

      if (phoneSends.length >= MAX_PER_PHONE_PER_HOUR) {
        const oldestMs = phoneSends[0];
        const waitSeconds = Math.max(1, Math.ceil((oldestMs + HOUR_MS - now) / 1000));
        const waitMinutes = Math.max(1, Math.ceil(waitSeconds / 60));
        return {
          allowed: false as const,
          status: 429,
          error: `Too many code requests for this number. Try again in ${waitMinutes} min.`,
          retryAfterSeconds: waitSeconds,
        };
      }

      const ipData = ipDoc.exists ? ipDoc.data()! : {};
      const ipSends = Array.isArray(ipData.sentTimestamps)
        ? (ipData.sentTimestamps as number[]).filter((ts) => ts > hourAgo)
        : [];

      if (ipSends.length >= MAX_PER_IP_PER_HOUR) {
        const oldestMs = ipSends[0];
        const waitSeconds = Math.max(1, Math.ceil((oldestMs + HOUR_MS - now) / 1000));
        const waitMinutes = Math.max(1, Math.ceil(waitSeconds / 60));
        return {
          allowed: false as const,
          status: 429,
          error: `Too many requests from this network. Try again in ${waitMinutes} min.`,
          retryAfterSeconds: waitSeconds,
        };
      }

      tx.set(phoneRateRef, {
        lastSentAt: now,
        sentTimestamps: [...phoneSends, now],
      });
      tx.set(ipRateRef, {
        sentTimestamps: [...ipSends, now],
      });
      tx.set(dailyCapRef, {
        dateKey,
        count: dailyCount + 1,
        updatedAt: now,
      });

      return { allowed: true as const };
    });

    if (!rateResult.allowed) {
      if ('dailyCapReached' in rateResult && rateResult.dailyCapReached) {
        console.error('[OTP] Global daily cap reached', {
          dateKey,
          count: rateResult.dailyCount,
          cap: dailyCap,
        });
      }
      return NextResponse.json(
        {
          error: rateResult.error,
          retryAfterSeconds:
            'retryAfterSeconds' in rateResult ? rateResult.retryAfterSeconds : undefined,
        },
        { status: rateResult.status }
      );
    }

    const code = generateSixDigitOtp();
    const codeHash = computeOtpHmac(code, normalizedPhone);
    const otpRequestRef = db.collection('otpRequests').doc(normalizedPhone);

    await otpRequestRef.set({
      codeHash,
      expiresAt: now + OTP_EXPIRY_MS,
      attempts: 0,
      createdAt: now,
    });

    let sendProvider: 'fast2sms' | 'console' = 'fast2sms';
    try {
      const provider = getSmsProvider();
      const sendResult = await provider.sendOtp(normalizedPhone, code);
      sendProvider = sendResult.provider;
    } catch (sendError) {
      await otpRequestRef.delete().catch(() => {});
      console.error('send-otp provider error:', {
        message: sendError instanceof Error ? sendError.message : 'Unknown SMS error',
      });
      return NextResponse.json(
        { error: 'Could not send the code. Please try again.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      cooldownSeconds: Math.floor(COOLDOWN_MS / 1000),
      ...(sendProvider === 'console' ? { devOtp: code } : {}),
    });
  } catch (error) {
    console.error('send-otp error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Could not send the code. Please try again.' },
      { status: 500 }
    );
  }
}
