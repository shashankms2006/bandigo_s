import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import { computeOtpHmac, generateSixDigitOtp } from '@/lib/otp';
import { getClientIp, hashIpForKey } from '@/lib/rate-limit';
import { getSmsProvider } from '@/lib/sms-provider';

export const runtime = 'nodejs';

const COOLDOWN_MS = 30 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_PER_PHONE_PER_HOUR = 5;
const MAX_PER_IP_PER_HOUR = 20;
const OTP_EXPIRY_MS = 5 * 60 * 1000;
const DEFAULT_DAILY_CAP = 200;

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;

    const db = getAdminDb();
    const userDoc = await db.collection('users').doc(auth.session.userId).get();
    if (!userDoc.exists || userDoc.data()?.status !== 'active') {
      return NextResponse.json({ error: 'Account unavailable.' }, { status: 401 });
    }

    const phone = String(userDoc.data()!.phone || '');
    if (!phone) {
      return NextResponse.json({ error: 'No phone number on file.' }, { status: 400 });
    }

    const now = Date.now();
    const hourAgo = now - HOUR_MS;
    const dateKey = new Date(now).toISOString().slice(0, 10);
    const parsedCap = Number.parseInt(process.env.OTP_DAILY_CAP || '', 10);
    const dailyCap =
      Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : DEFAULT_DAILY_CAP;

    const phoneRateRef = db.collection('otpRateLimits').doc(`phone_${phone}`);
    const ipRateRef = db
      .collection('otpRateLimits')
      .doc(`ip_${hashIpForKey(getClientIp(request))}`);
    const dailyCapRef = db.collection('otpRateLimits').doc(`daily_${dateKey}`);

    const rate = await db.runTransaction(async (tx) => {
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
          error: 'Verification is temporarily unavailable. Please try again later.',
        };
      }

      const phoneData = phoneDoc.exists ? phoneDoc.data()! : {};
      const lastSentAt = typeof phoneData.lastSentAt === 'number' ? phoneData.lastSentAt : 0;
      if (now - lastSentAt < COOLDOWN_MS) {
        const waitSeconds = Math.ceil((COOLDOWN_MS - (now - lastSentAt)) / 1000);
        return {
          allowed: false as const,
          status: 429,
          error: `Please wait ${waitSeconds}s before requesting another code.`,
        };
      }

      const phoneSends = Array.isArray(phoneData.sends)
        ? (phoneData.sends as number[]).filter((ts) => ts > hourAgo)
        : [];
      if (phoneSends.length >= MAX_PER_PHONE_PER_HOUR) {
        return {
          allowed: false as const,
          status: 429,
          error: 'Too many codes requested for this number. Try again later.',
        };
      }

      const ipData = ipDoc.exists ? ipDoc.data()! : {};
      const ipSends = Array.isArray(ipData.sends)
        ? (ipData.sends as number[]).filter((ts) => ts > hourAgo)
        : [];
      if (ipSends.length >= MAX_PER_IP_PER_HOUR) {
        return {
          allowed: false as const,
          status: 429,
          error: 'Too many code requests from this network. Try again later.',
        };
      }

      tx.set(phoneRateRef, { lastSentAt: now, sends: [...phoneSends, now] });
      tx.set(ipRateRef, { sends: [...ipSends, now] });
      tx.set(dailyCapRef, { count: dailyCount + 1, updatedAt: now });
      return { allowed: true as const };
    });

    if (!rate.allowed) {
      return NextResponse.json({ error: rate.error }, { status: rate.status });
    }

    const code = generateSixDigitOtp();
    const codeHash = computeOtpHmac(code, phone);

    await db.collection('otpRequests').doc(phone).set({
      codeHash,
      createdAt: now,
      expiresAt: now + OTP_EXPIRY_MS,
      attempts: 0,
    });

    const smsProvider = getSmsProvider();
    const sendResult = await smsProvider.sendOtp(phone, code);

    const digits = phone.replace(/\D/g, '').slice(-10);
    const maskedPhone =
      digits.length === 10 ? `+91 ${digits.slice(0, 2)}••• ••${digits.slice(7)}` : '';

    return NextResponse.json({
      ok: true,
      cooldownSeconds: 30,
      maskedPhone,
      ...(sendResult.provider === 'console' ? { devOtp: code } : {}),
    });
  } catch (err) {
    console.error('[SendReverifyOtp] Error:', err);
    return NextResponse.json(
      { error: 'Could not send verification code. Please try again.' },
      { status: 500 }
    );
  }
}
