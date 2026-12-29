import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireStaffSession } from '@/lib/auth-server';
import { canAddMenuItem, canRemoveMenuItem } from '@/lib/roles';
import { generateText } from '@/lib/ai/gemini';
import { consumeAiQuota } from '@/lib/ai/limits';
import {
  SUPPORTED_LANGUAGES,
  type LangCode,
  type MenuItemRecord,
  type MenuItemTranslation,
} from '@/lib/types';

export const runtime = 'nodejs';

const createDishSchema = z.object({
  name: z.string().trim().min(2, 'Dish name is required.').max(80),
  description: z.string().trim().max(300).default(''),
  price: z.coerce.number().min(1, 'Price must be at least ₹1.').max(50000),
  isVeg: z.boolean().default(true),
  tags: z.array(z.string().trim().min(1).max(30)).max(6).default([]),
  imageId: z.string().trim().max(64).nullable().optional(),
  imageAiGenerated: z.boolean().default(false),
  aiDescription: z.boolean().default(false),
});

const TARGET_LANGS: LangCode[] = ['te', 'kn', 'hi', 'ta'];

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
}

async function translateDishAllLanguages(params: {
  db: FirebaseFirestore.Firestore;
  userId: string;
  name: string;
  description: string;
}): Promise<{
  translations: Partial<Record<LangCode, MenuItemTranslation>>;
  warning?: string;
}> {
  const { db, userId, name, description } = params;

  const base: Partial<Record<LangCode, MenuItemTranslation>> = {
    en: { name, description },
  };

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      translations: base,
      warning: 'Dish saved. Multi-language auto-translation skipped (Gemini key not configured).',
    };
  }

  try {
    const quota = await consumeAiQuota({
      db,
      userId,
      role: 'owner',
      kind: 'text',
    });
    if (!quota.allowed) {
      return {
        translations: base,
        warning: 'Dish saved without auto-translation because the daily AI limit was reached.',
      };
    }

    const langLabels = Object.fromEntries(
      TARGET_LANGS.map((code) => [
        code,
        SUPPORTED_LANGUAGES.find((l) => l.code === code)?.englishName || code,
      ])
    );

    const raw = await generateText({
      systemInstruction:
        'You translate an Indian food truck dish name and description into Telugu (te), Kannada (kn), Hindi (hi), and Tamil (ta). Return ONLY valid JSON with keys te, kn, hi, ta, where each value is {"name": "...", "description": "..."}. Keep dish names natural and appetizing.',
      userPrompt: JSON.stringify({
        languages: langLabels,
        dish: { name, description },
      }),
      temperature: 0.2,
      jsonMode: true,
    });

    const parsed = JSON.parse(raw) as Record<
      string,
      { name?: string; description?: string }
    >;

    const batch = db.batch();
    const now = Date.now();

    for (const code of TARGET_LANGS) {
      const entry = parsed?.[code];
      if (entry && typeof entry.name === 'string' && entry.name.trim()) {
        const tName = entry.name.trim().slice(0, 120);
        const tDesc = typeof entry.description === 'string' ? entry.description.trim().slice(0, 400) : '';
        base[code] = { name: tName, description: tDesc };

        batch.set(
          db.collection('translations').doc(`${hashText(name)}_${code}`),
          { sourceText: name, translatedText: tName, targetLang: code, updatedAt: now },
          { merge: true }
        );
        if (description && tDesc) {
          batch.set(
            db.collection('translations').doc(`${hashText(description)}_${code}`),
            { sourceText: description, translatedText: tDesc, targetLang: code, updatedAt: now },
            { merge: true }
          );
        }
      }
    }

    await batch.commit();
    return { translations: base };
  } catch (err) {
    console.warn('[OwnerMenu] Auto-translation skipped:', err instanceof Error ? err.message : 'error');
    return {
      translations: base,
      warning: 'Dish saved. Automatic translations could not be generated right now.',
    };
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireStaffSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const db = getAdminDb();
    const snap = await db
      .collection('menus')
      .where('truckId', '==', session.truckId)
      .get();

    const items: MenuItemRecord[] = snap.docs
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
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
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    return NextResponse.json({ items });
  } catch (err) {
    console.error('[OwnerMenu] GET error:', err);
    return NextResponse.json({ error: 'Unable to load menu.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireStaffSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;
    if (!canAddMenuItem(session.role)) {
      return NextResponse.json(
        { error: 'Only Owner or All-in-One role can add menu items.' },
        { status: 403 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = createDishSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid dish details.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const {
      name,
      description,
      price,
      isVeg,
      tags,
      imageId,
      imageAiGenerated,
      aiDescription,
    } = parsed.data;

    // Verify image belongs to this truck if provided
    let verifiedImageId: string | null = null;
    if (imageId) {
      const imgDoc = await db.collection('menuImages').doc(imageId).get();
      if (imgDoc.exists && imgDoc.data()?.truckId === session.truckId) {
        verifiedImageId = imgDoc.id;
      }
    }

    const { translations, warning } = await translateDishAllLanguages({
      db,
      userId: session.userId,
      name,
      description,
    });

    const now = Date.now();
    const ref = db.collection('menus').doc();
    const record = {
      truckId: session.truckId!,
      name,
      description,
      price: Math.round(price),
      isVeg,
      isAvailable: true,
      tags,
      imageId: verifiedImageId,
      imageAiGenerated: Boolean(verifiedImageId && imageAiGenerated),
      aiDescription,
      translations,
      createdAt: now,
      updatedAt: now,
    };

    await ref.set(record);

    return NextResponse.json(
      {
        item: { id: ref.id, ...record } satisfies MenuItemRecord,
        warning: warning || null,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[OwnerMenu] POST error:', err);
    return NextResponse.json({ error: 'Unable to save dish.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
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

    const dishId = request.nextUrl.searchParams.get('id')?.trim();
    if (!dishId) {
      return NextResponse.json({ error: 'Dish ID is required.' }, { status: 400 });
    }

    const db = getAdminDb();
    const ref = db.collection('menus').doc(dishId);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.truckId !== session.truckId) {
      return NextResponse.json({ error: 'Dish not found.' }, { status: 404 });
    }

    const imageId = snap.data()?.imageId;
    await ref.delete();
    if (typeof imageId === 'string' && imageId) {
      await db.collection('menuImages').doc(imageId).delete().catch(() => {});
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[OwnerMenu] DELETE error:', err);
    return NextResponse.json({ error: 'Unable to remove dish.' }, { status: 500 });
  }
}
