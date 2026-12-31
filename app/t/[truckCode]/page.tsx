import React from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  DEVICE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyDeviceToken,
  verifySessionToken,
} from '@/lib/cookies';
import { normalizeTruckCode } from '@/lib/truck-validation';
import { TruckMenuView } from '@/components/TruckMenuView';
import type { LangCode, MenuItemRecord, MenuItemTranslation } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function TruckMenuPage({
  params,
}: {
  params: { truckCode: string };
}) {
  const code = normalizeTruckCode(decodeURIComponent(params.truckCode || ''));
  const db = getAdminDb();

  const snapshot = await db
    .collection('trucks')
    .where('truckCode', '==', code)
    .limit(1)
    .get();

  const cookieStore = cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = sessionToken ? await verifySessionToken(sessionToken) : null;

  let rememberedName: string | null = session?.name ?? null;
  if (!rememberedName) {
    const devToken = cookieStore.get(DEVICE_COOKIE_NAME)?.value;
    const devPayload = devToken ? await verifyDeviceToken(devToken) : null;
    if (devPayload?.kind === 'customer') {
      const devSnap = await db.collection('trustedDevices').doc(devPayload.deviceId).get();
      const devData = devSnap.exists ? devSnap.data() : null;
      const now = Date.now();
      if (
        devData &&
        !devData.revoked &&
        devData.kind === 'customer' &&
        (!devData.expiresAt || Number(devData.expiresAt) > now)
      ) {
        const userSnap = await db.collection('users').doc(String(devData.userId)).get();
        if (userSnap.exists && userSnap.data()?.status === 'active') {
          rememberedName = String(userSnap.data()?.name || devPayload.name || '').trim() || null;
        }
      }
    }
  }

  const backHref =
    session?.role === 'owner' || session?.role === 'all_in_one'
      ? '/owner'
      : session?.role === 'cashier'
      ? '/counter'
      : session?.role === 'cook'
      ? '/kitchen'
      : session?.role === 'customer'
      ? '/customer/scan'
      : '/login';

  if (snapshot.empty) {
    return (
      <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-[390px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-error-tint text-error flex items-center justify-center mx-auto">
            <span aria-hidden="true" className="material-symbols-outlined text-[32px]">
              search_off
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-title text-title text-on-surface">
              This truck was not found
            </h1>
            <p className="font-body text-body text-secondary">
              No food truck matches code{' '}
              <span className="font-semibold text-on-surface">{code || '—'}</span>.
            </p>
          </div>

          <Link
            href={backHref}
            className="w-full min-h-[56px] py-2.5 px-4 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
              qr_code_scanner
            </span>
            <span>Scan another truck</span>
          </Link>
        </div>
      </div>
    );
  }

  const truckDoc = snapshot.docs[0];
  const truckData = truckDoc.data();
  const truckName = String(truckData.name || 'BandiGo Truck');
  const truckCode = String(truckData.truckCode || code);
  const isOnline = Boolean(truckData.isOnline ?? false);

  const menuSnap = await db
    .collection('menus')
    .where('truckId', '==', truckDoc.id)
    .get();

  const items: MenuItemRecord[] = menuSnap.docs
    .map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        truckId: String(d.truckId || truckDoc.id),
        name: String(d.name || ''),
        description: String(d.description || ''),
        price: Number(d.price || 0),
        isVeg: Boolean(d.isVeg ?? true),
        isAvailable: d.isAvailable !== false,
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        imageId: d.imageId ? String(d.imageId) : null,
        imageAiGenerated: Boolean(d.imageAiGenerated),
        aiDescription: Boolean(d.aiDescription),
        translations:
          d.translations && typeof d.translations === 'object'
            ? (d.translations as Partial<Record<LangCode, MenuItemTranslation>>)
            : undefined,
        createdAt: Number(d.createdAt || 0),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);

  return (
    <TruckMenuView
      truckName={truckName}
      truckCode={truckCode}
      isOnline={isOnline}
      upiEnabled={Boolean(truckData.upiEnabled ?? false)}
      upiPayeeName={typeof truckData.upiPayeeName === 'string' ? truckData.upiPayeeName : null}
      viewerName={rememberedName}
      viewerRole={session?.role ?? null}
      isAuthenticated={Boolean(session)}
      isCustomerSession={Boolean(session && session.role === 'customer')}
      backHref={backHref}
      isCustomerOrGuest={!session || session.role === 'customer'}
      initialItems={items}
    />
  );
}
