import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireStaffSession } from '@/lib/auth-server';
import {
  canEditMenuItem,
  canRemoveMenuItem,
  canToggleMenuAvailability,
} from '@/lib/roles';
import type { LangCode, MenuItemRecord, MenuItemTranslation } from '@/lib/types';

export const runtime = 'nodejs';

const patchMenuItemSchema = z
  .object({
    name: z.string().trim().min(2, 'Dish name is required.').max(80).optional(),
    description: z.string().trim().max(300).optional(),
    price: z.coerce.number().min(1, 'Price must be at least ₹1.').max(50000).optional(),
    isVeg: z.boolean().optional(),
    tags: z.array(z.string().trim().min(1).max(30)).max(6).optional(),
    isAvailable: z.boolean().optional(),
  })
  .refine((val) => Object.keys(val).length > 0, {
    message: 'No update fields provided.',
  });

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireStaffSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const dishId = context.params.id?.trim();
    if (!dishId) {
      return NextResponse.json({ error: 'Dish ID is required.' }, { status: 400 });
    }

    const raw = await request.json().catch(() => null);
    const parsed = patchMenuItemSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid dish update.' },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const hasDetailEdit =
      payload.name !== undefined ||
      payload.description !== undefined ||
      payload.price !== undefined ||
      payload.isVeg !== undefined ||
      payload.tags !== undefined;

    if (hasDetailEdit && !canEditMenuItem(session.role)) {
      return NextResponse.json(
        { error: 'Your role can only change item availability.' },
        { status: 403 }
      );
    }

    if (payload.isAvailable !== undefined && !canToggleMenuAvailability(session.role)) {
      return NextResponse.json(
        { error: 'You do not have permission to change availability.' },
        { status: 403 }
      );
    }

    const db = getAdminDb();
    const ref = db.collection('menus').doc(dishId);
    const snap = await ref.get();
    if (!snap.exists || String(snap.data()?.truckId || '') !== session.truckId) {
      return NextResponse.json({ error: 'Dish not found.' }, { status: 404 });
    }

    const existing = snap.data()!;
    const now = Date.now();
    const updates: Record<string, unknown> = { updatedAt: now };

    if (payload.name !== undefined) updates.name = payload.name;
    if (payload.description !== undefined) updates.description = payload.description;
    if (payload.price !== undefined) updates.price = Math.round(payload.price);
    if (payload.isVeg !== undefined) updates.isVeg = payload.isVeg;
    if (payload.tags !== undefined) updates.tags = payload.tags;
    if (payload.isAvailable !== undefined) updates.isAvailable = payload.isAvailable;

    // Keep English translation entry synchronized with edits
    if (payload.name !== undefined || payload.description !== undefined) {
      const existingTranslations =
        existing.translations && typeof existing.translations === 'object'
          ? { ...(existing.translations as Partial<Record<LangCode, MenuItemTranslation>>) }
          : {};
      existingTranslations.en = {
        name: payload.name ?? String(existing.name || ''),
        description: payload.description ?? String(existing.description || ''),
      };
      updates.translations = existingTranslations;
    }

    await ref.update(updates);
    const updatedSnap = await ref.get();
    const d = updatedSnap.data()!;

    const item: MenuItemRecord = {
      id: updatedSnap.id,
      truckId: String(d.truckId || session.truckId),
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

    return NextResponse.json({ ok: true, item });
  } catch (err) {
    console.error('[OwnerMenuItem] PATCH error:', err);
    return NextResponse.json({ error: 'Unable to update dish.' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireStaffSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    if (!canRemoveMenuItem(session.role)) {
      return NextResponse.json(
        { error: 'Only Owner or All-in-One role can remove menu items.' },
        { status: 403 }
      );
    }

    const dishId = context.params.id?.trim();
    if (!dishId) {
      return NextResponse.json({ error: 'Dish ID is required.' }, { status: 400 });
    }

    const db = getAdminDb();
    const ref = db.collection('menus').doc(dishId);
    const snap = await ref.get();
    if (!snap.exists || String(snap.data()?.truckId || '') !== session.truckId) {
      return NextResponse.json({ error: 'Dish not found.' }, { status: 404 });
    }

    const imageId = snap.data()?.imageId;
    await ref.delete();
    if (typeof imageId === 'string' && imageId) {
      await db.collection('menuImages').doc(imageId).delete().catch(() => {});
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[OwnerMenuItem] DELETE error:', err);
    return NextResponse.json({ error: 'Unable to remove dish.' }, { status: 500 });
  }
}
