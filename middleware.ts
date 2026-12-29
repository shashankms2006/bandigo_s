import { NextRequest, NextResponse } from 'next/server';
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/cookies';
import { ROLE_DESTINATIONS, type StaffRole } from '@/lib/types';

const PROTECTED_STAFF_PREFIXES: Array<{ prefix: string; allowedRoles: StaffRole[] }> = [
  { prefix: '/owner/menu', allowedRoles: ['owner', 'cashier', 'cook', 'all_in_one'] },
  { prefix: '/counter', allowedRoles: ['cashier', 'all_in_one'] },
  { prefix: '/kitchen', allowedRoles: ['cook', 'all_in_one'] },
  { prefix: '/owner', allowedRoles: ['owner', 'all_in_one'] },
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = sessionToken ? await verifySessionToken(sessionToken) : null;

  // 1. Customer routes (/customer, /customer/*)
  if (pathname === '/customer' || pathname.startsWith('/customer/')) {
    if (!session) {
      const res = NextResponse.redirect(new URL('/auth?role=customer', request.url));
      if (sessionToken) clearSessionCookie(res);
      return res;
    }

    if (session.role !== 'customer') {
      return NextResponse.redirect(
        new URL(ROLE_DESTINATIONS[session.role] || '/login', request.url)
      );
    }

    return NextResponse.next();
  }

  // 2. Staff-only protected routes (/counter/*, /kitchen/*, /owner/*)
  const matchedStaff = PROTECTED_STAFF_PREFIXES.find(
    (entry) => pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`)
  );

  if (matchedStaff) {
    if (!session) {
      const res = NextResponse.redirect(new URL('/login', request.url));
      if (sessionToken) clearSessionCookie(res);
      return res;
    }

    if (session.role === 'customer' || !matchedStaff.allowedRoles.includes(session.role)) {
      const destination = ROLE_DESTINATIONS[session.role] || '/login';
      return NextResponse.redirect(new URL(destination, request.url));
    }

    return NextResponse.next();
  }

  // 3. / and /login never auto-redirect from any valid session
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/counter/:path*',
    '/kitchen/:path*',
    '/owner/:path*',
    '/customer',
    '/customer/:path*',
    '/t/:path*',
  ],
};
