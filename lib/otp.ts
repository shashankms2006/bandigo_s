import crypto from 'node:crypto';

export function getOtpSecret(): string {
  const secret = process.env.OTP_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('OTP_SECRET environment variable must be set (at least 16 characters).');
  }
  return secret;
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function computeOtpHmac(code: string, e164Phone: string): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${code}${e164Phone}`)
    .digest('hex');
}

export function verifyOtpHmac(code: string, e164Phone: string, storedHex: string): boolean {
  if (!storedHex || !/^[0-9a-f]+$/i.test(storedHex)) {
    return false;
  }
  const computedHex = computeOtpHmac(code, e164Phone);
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(storedHex, 'hex');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
