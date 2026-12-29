import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';

export const runtime = 'nodejs';

const decisionSchema = z.object({
  action: z.enum(['approve', 'reject']),
});

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = decisionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Action must be approve or reject.' }, { status: 400 });
    }

    const reqId = context.params.id;
    const db = getAdminDb();
    const reqRef = db.collection('joinRequests').doc(reqId);
    const reqDoc = await reqRef.get();

    if (!reqDoc.exists) {
      return NextResponse.json({ error: 'Join request not found.' }, { status: 404 });
    }

    const reqData = reqDoc.data()!;
    if (String(reqData.truckId || '') !== session.truckId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const userId = String(reqData.userId || '');
    const userRef = db.collection('users').doc(userId);
    const now = Date.now();
    const nextRequestStatus = parsed.data.action === 'approve' ? 'approved' : 'rejected';
    const nextUserStatus = parsed.data.action === 'approve' ? 'active' : 'disabled';

    await db.runTransaction(async (tx) => {
      tx.update(reqRef, {
        status: nextRequestStatus,
        updatedAt: now,
      });
      tx.update(userRef, {
        status: nextUserStatus,
      });
    });

    return NextResponse.json({
      ok: true,
      id: reqId,
      status: nextRequestStatus,
    });
  } catch (error) {
    console.error('PATCH /api/join-requests/[id] error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to process join request.' }, { status: 500 });
  }
}
