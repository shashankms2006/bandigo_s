import React from 'react';
import { notFound } from 'next/navigation';
import { getAdminDb } from '@/lib/firebase-admin';
import { MockPayClient } from '@/components/MockPayClient';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function MockPayPage({
  params,
}: {
  params: { merchantOrderId: string };
}) {
  if (
    process.env.NODE_ENV === 'production' ||
    (process.env.PAYMENT_PROVIDER || 'mock').trim().toLowerCase() !== 'mock'
  ) {
    notFound();
  }

  const merchantOrderId = decodeURIComponent(params.merchantOrderId || '').trim();
  if (!merchantOrderId) {
    notFound();
  }

  const db = getAdminDb();
  const snap = await db
    .collection('orders')
    .where('payment.merchantOrderId', '==', merchantOrderId)
    .limit(1)
    .get();

  if (snap.empty) {
    notFound();
  }

  const doc = snap.docs[0];
  const d = doc.data();

  return (
    <MockPayClient
      orderId={doc.id}
      merchantOrderId={merchantOrderId}
      truckName={String(d.truckName || 'BandiGo Truck')}
      amountInr={Number(d.total || 0)}
      ownerUpiSnapshot={
        typeof d.payment?.ownerUpiSnapshot === 'string'
          ? d.payment.ownerUpiSnapshot
          : null
      }
      expiresAt={typeof d.expiresAt === 'number' ? d.expiresAt : Date.now() + 300_000}
      status={String(d.status || 'payment_pending')}
      isStaffOrder={Boolean(d.placedByStaffId)}
    />
  );
}
