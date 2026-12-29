import { SignJWT, jwtVerify } from 'jose';
import type { NextResponse } from 'next/server';
import type {
  DevicePayload,
  LangCode,
  OtpVerifiedPayload,
  ReverifyPayload,
  SessionPayload,
  TrustedDeviceKind,
  UserRole,
} from './types';

export const SESSION_COOKIE_NAME = 'bandigo_session';
export const DEVICE_COOKIE_NAME = 'bandigo_device';
export const OTP_VERIFIED_COOKIE_NAME = 'bandigo_otp_verified';
export const REVERIFY_COOKIE_NAME = 'bandigo_reverified';
export const LANG_COOKIE_NAME = 'bandigo_lang';

export const STAFF_SESSION_SECONDS = 60 * 60 * 12; // 12 hours JWT cap (browser-session cookie)
export const CUSTOMER_SESSION_REMEMBER_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const CUSTOMER_SESSION_SHORT_SECONDS = 60 * 60 * 12;
export const CUSTOMER_DEVICE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const STAFF_DEVICE_MAX_AGE_SECONDS = 60 * 60 * 24 * 90; // 90 days
export const OTP_VERIFIED_MAX_AGE_SECONDS = 60 * 15; // 15 minutes
export const REVERIFY_MAX_AGE_SECONDS = 60 * 10; // 10 minutes

function getSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('SESSION_SECRET environment variable must be set (at least 16 characters).');
  }
  return new TextEncoder().encode(secret);
}

function isValidRole(value: unknown): value is UserRole {
  return (
    value === 'customer' ||
    value === 'owner' ||
    value === 'cashier' ||
    value === 'cook' ||
    value === 'all_in_one'
  );
}

function isValidDeviceKind(value: unknown): value is TrustedDeviceKind {
  return value === 'customer' || value === 'staff' || value === 'shared_tablet';
}

export function isValidLangCode(value: unknown): value is LangCode {
  return (
    value === 'en' ||
    value === 'te' ||
    value === 'kn' ||
    value === 'hi' ||
    value === 'ta'
  );
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  const ttlSeconds =
    payload.role === 'customer'
      ? payload.rememberMe
        ? CUSTOMER_SESSION_REMEMBER_SECONDS
        : CUSTOMER_SESSION_SHORT_SECONDS
      : STAFF_SESSION_SECONDS;

  return new SignJWT({
    userId: payload.userId,
    role: payload.role,
    truckId: payload.truckId,
    name: payload.name,
    preferredLanguage: payload.preferredLanguage,
    rememberMe: Boolean(payload.rememberMe),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.userId === 'string' &&
      isValidRole(payload.role) &&
      (typeof payload.truckId === 'string' || payload.truckId === null) &&
      typeof payload.name === 'string'
    ) {
      return {
        userId: payload.userId,
        role: payload.role,
        truckId: payload.truckId,
        name: payload.name,
        preferredLanguage: isValidLangCode(payload.preferredLanguage)
          ? payload.preferredLanguage
          : 'en',
        rememberMe: Boolean(payload.rememberMe),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function signDeviceToken(payload: DevicePayload): Promise<string> {
  const ttl =
    payload.kind === 'customer'
      ? CUSTOMER_DEVICE_MAX_AGE_SECONDS
      : STAFF_DEVICE_MAX_AGE_SECONDS;

  return new SignJWT({
    deviceId: payload.deviceId,
    kind: payload.kind,
    userId: payload.userId,
    role: payload.role,
    name: payload.name,
    truckId: payload.truckId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(getSecretKey());
}

export async function verifyDeviceToken(token: string): Promise<DevicePayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.deviceId === 'string' &&
      isValidDeviceKind(payload.kind) &&
      typeof payload.userId === 'string' &&
      isValidRole(payload.role) &&
      typeof payload.name === 'string' &&
      (typeof payload.truckId === 'string' || payload.truckId === null)
    ) {
      return {
        deviceId: payload.deviceId,
        kind: payload.kind,
        userId: payload.userId,
        role: payload.role,
        name: payload.name,
        truckId: payload.truckId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function signOtpVerifiedToken(payload: OtpVerifiedPayload): Promise<string> {
  return new SignJWT({
    phone: payload.phone,
    purpose: payload.purpose,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${OTP_VERIFIED_MAX_AGE_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifyOtpVerifiedToken(
  token: string
): Promise<OtpVerifiedPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.phone === 'string' &&
      (payload.purpose === 'signup' || payload.purpose === 'reset')
    ) {
      return {
        phone: payload.phone,
        purpose: payload.purpose,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function signReverifyToken(payload: ReverifyPayload): Promise<string> {
  return new SignJWT({
    userId: payload.userId,
    method: payload.method,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${REVERIFY_MAX_AGE_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifyReverifyToken(token: string): Promise<ReverifyPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (
      typeof payload.userId === 'string' &&
      (payload.method === 'password' || payload.method === 'otp')
    ) {
      return {
        userId: payload.userId,
        method: payload.method,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function attachSessionCookie(
  response: NextResponse,
  token: string,
  options?: { role: UserRole; rememberMe?: boolean }
): void {
  // Staff sessions use browser-session cookies (no maxAge) so closing the browser requires PIN unlock next time.
  // Customers with rememberMe stay remembered for 30 days.
  const maxAge =
    options?.role === 'customer' && options.rememberMe
      ? CUSTOMER_SESSION_REMEMBER_SECONDS
      : undefined;

  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    ...(maxAge !== undefined ? { maxAge } : {}),
  });
}

export function attachDeviceCookie(
  response: NextResponse,
  token: string,
  kind: TrustedDeviceKind = 'staff'
): void {
  const maxAge =
    kind === 'customer' ? CUSTOMER_DEVICE_MAX_AGE_SECONDS : STAFF_DEVICE_MAX_AGE_SECONDS;

  response.cookies.set({
    name: DEVICE_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

export function attachOtpVerifiedCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: OTP_VERIFIED_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: OTP_VERIFIED_MAX_AGE_SECONDS,
  });
}

export function attachReverifyCookie(response: NextResponse, token: string): void {
  response.cookies.set({
    name: REVERIFY_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: REVERIFY_MAX_AGE_SECONDS,
  });
}

export function attachLangCookie(response: NextResponse, lang: LangCode): void {
  response.cookies.set({
    name: LANG_COOKIE_NAME,
    value: lang,
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: STAFF_DEVICE_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function clearDeviceCookie(response: NextResponse): void {
  response.cookies.set({
    name: DEVICE_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function clearOtpVerifiedCookie(response: NextResponse): void {
  response.cookies.set({
    name: OTP_VERIFIED_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export function clearReverifyCookie(response: NextResponse): void {
  response.cookies.set({
    name: REVERIFY_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
