import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}

export function hashIpForKey(ip: string): string {
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

async function checkSlidingWindow(params: {
  db: Firestore;
  collection: string;
  docId: string;
  windowMs: number;
  maxAttempts: number;
}): Promise<{ allowed: boolean; waitMinutes?: number }> {
  const { db, collection, docId, windowMs, maxAttempts } = params;
  const now = Date.now();
  const windowStart = now - windowMs;
  const ref = db.collection(collection).doc(docId);

  return db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    const data = doc.exists ? doc.data()! : {};
    const attempts = Array.isArray(data.timestamps)
      ? (data.timestamps as number[]).filter((ts) => ts > windowStart)
      : [];

    if (attempts.length >= maxAttempts) {
      const oldest = attempts[0];
      const waitMinutes = Math.max(1, Math.ceil((oldest + windowMs - now) / 60_000));
      return { allowed: false, waitMinutes };
    }

    tx.set(ref, { timestamps: [...attempts, now] });
    return { allowed: true };
  });
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS_PER_IP = 30;

export async function checkLoginIpRateLimit(
  db: Firestore,
  request: NextRequest
): Promise<{ allowed: boolean; waitMinutes?: number }> {
  const ipKey = hashIpForKey(getClientIp(request));
  return checkSlidingWindow({
    db,
    collection: 'loginRateLimits',
    docId: `ip_${ipKey}`,
    windowMs: LOGIN_WINDOW_MS,
    maxAttempts: MAX_LOGIN_ATTEMPTS_PER_IP,
  });
}

const PIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_PIN_ATTEMPTS_PER_DEVICE = 12;
const MAX_PIN_ATTEMPTS_PER_IP = 30;

export async function checkPinRateLimit(
  db: Firestore,
  request: NextRequest,
  deviceId: string
): Promise<{ allowed: boolean; waitMinutes?: number }> {
  const ipKey = hashIpForKey(getClientIp(request));
  const safeDevice = crypto.createHash('sha256').update(deviceId).digest('hex').slice(0, 24);

  const [devRes, ipRes] = await Promise.all([
    checkSlidingWindow({
      db,
      collection: 'pinRateLimits',
      docId: `dev_${safeDevice}`,
      windowMs: PIN_WINDOW_MS,
      maxAttempts: MAX_PIN_ATTEMPTS_PER_DEVICE,
    }),
    checkSlidingWindow({
      db,
      collection: 'pinRateLimits',
      docId: `ip_${ipKey}`,
      windowMs: PIN_WINDOW_MS,
      maxAttempts: MAX_PIN_ATTEMPTS_PER_IP,
    }),
  ]);

  if (!devRes.allowed) return devRes;
  if (!ipRes.allowed) return ipRes;
  return { allowed: true };
}
