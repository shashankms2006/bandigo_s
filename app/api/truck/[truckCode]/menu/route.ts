import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { normalizeTruckCode } from '@/lib/truck-validation';
import type { LangCode, MenuItemRecord, MenuItemTranslation } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  _request: NextRequest,
  context: { params: { truckCode: string } }
) {
  try {
    const code = normalizeTruckCode(decodeURIComponent(context.params.truckCode || ''));
    if (!code) {
      return NextResponse.json({ error: 'Invalid truck code.' }, { status: 400 });
    }

    const db = getAdminDb();
    const truckSnap = await db
      .collection('trucks')
      .where('truckCode', '==', code)
      .limit(1)
      .get();

    if (truckSnap.empty) {
      return NextResponse.json({ error: 'Truck not found.' }, { status: 404 });
    }

    const truckDoc = truckSnap.docs[0];
    const truckData = truckDoc.data();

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
          updatedAt: d.updatedAt ? Number(d.updatedAt) : undefined,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    return NextResponse.json({
      truckCode: String(truckData.truckCode || code),
      truckName: String(truckData.name || 'BandiGo Truck'),
      isOnline: Boolean(truckData.isOnline ?? false),
      items,
    });
  } catch (err) {
    console.error('[TruckPublicMenu] GET error:', err);
    return NextResponse.json({ error: 'Unable to load menu.' }, { status: 500 });
  }
}
