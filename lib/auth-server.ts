import { NextRequest, NextResponse } from 'next/server';
import {
  REVERIFY_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyReverifyToken,
  verifySessionToken,
} from '@/lib/cookies';
import type { SessionPayload, UserRole } from '@/lib/types';
import { isOwnerLike, isStaffRole } from '@/lib/roles';

export type AuthResult =
  | { session: SessionPayload; error?: undefined }
  | { session?: undefined; error: NextResponse };

export async function requireSession(request: NextRequest): Promise<AuthResult> {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;
  if (!session) {
    return {
      error: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }
  return { session };
}

export async function requireRoles(
  request: NextRequest,
  allowedRoles: ReadonlyArray<UserRole>,
  errorMessage = 'Forbidden.'
): Promise<AuthResult> {
  const auth = await requireSession(request);
  if (auth.error) return auth;
  if (!allowedRoles.includes(auth.session.role) || !auth.session.truckId) {
    return {
      error: NextResponse.json({ error: errorMessage }, { status: 403 }),
    };
  }
  return auth;
}

export async function requireStaffSession(request: NextRequest): Promise<AuthResult> {
  const auth = await requireSession(request);
  if (auth.error) return auth;
  if (!isStaffRole(auth.session.role) || !auth.session.truckId) {
    return {
      error: NextResponse.json({ error: 'Staff access required.' }, { status: 403 }),
    };
  }
  return auth;
}

export async function requireOwnerSession(request: NextRequest): Promise<AuthResult> {
  const auth = await requireSession(request);
  if (auth.error) return auth;
  if (!isOwnerLike(auth.session.role) || !auth.session.truckId) {
    return {
      error: NextResponse.json({ error: 'Owner access required.' }, { status: 403 }),
    };
  }
  return auth;
}

export async function hasRecentReverification(
  request: NextRequest,
  userId: string
): Promise<boolean> {
  const token = request.cookies.get(REVERIFY_COOKIE_NAME)?.value;
  if (!token) return false;
  const payload = await verifyReverifyToken(token);
  return Boolean(payload && payload.userId === userId);
}

export async function requireReverification(
  request: NextRequest,
  userId: string
): Promise<NextResponse | null> {
  const ok = await hasRecentReverification(request, userId);
  if (!ok) {
    return NextResponse.json(
      {
        error: 'Please re-verify your identity before completing this action.',
        code: 'reverify_required',
      },
      { status: 403 }
    );
  }
  return null;
}
