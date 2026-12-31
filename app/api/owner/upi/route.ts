import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession, requireReverification } from '@/lib/auth-server';

export const runtime = 'nodejs';

const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

const updateUpiSchema = z
  .object({
    upiId: z
      .string()
      .trim()
      .max(321)
      .refine((v) => v === '' || UPI_ID_REGEX.test(v), {
        message: 'Enter a valid UPI ID (e.g. name@okaxis or truck@ybl).',
      }),
    upiPayeeName: z.string().trim().max(80).default(''),
    upiEnabled: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.upiEnabled && !UPI_ID_REGEX.test(data.upiId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['upiId'],
        message: 'Enter a valid UPI ID before enabling UPI payments.',
      });
    }
  });

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const reverifyErr = await requireReverification(request, session.userId);
    if (reverifyErr) return reverifyErr;

    const raw = await request.json().catch(() => null);
    const parsed = updateUpiSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid UPI settings.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const truckRef = db.collection('trucks').doc(session.truckId!);
    const now = Date.now();
    const upiId = parsed.data.upiId ? parsed.data.upiId.trim() : null;
    const upiPayeeName = parsed.data.upiPayeeName ? parsed.data.upiPayeeName.trim() : null;

    await truckRef.set(
      {
        upiId,
        upiPayeeName,
        upiEnabled: parsed.data.upiEnabled,
        updatedAt: now,
        updatedBy: session.userId,
      },
      { merge: true }
    );

    return NextResponse.json({
      ok: true,
      upiId,
      upiPayeeName,
      upiEnabled: parsed.data.upiEnabled,
    });
  } catch (err) {
    console.error('[OwnerUPI] PATCH error:', err);
    return NextResponse.json(
      { error: 'Unable to update UPI settings.' },
      { status: 500 }
    );
  }
}
