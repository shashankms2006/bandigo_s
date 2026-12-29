import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { generateText } from '@/lib/ai/gemini';
import { consumeAiQuota } from '@/lib/ai/limits';
import {
  SUPPORTED_LANGUAGES,
  type LangCode,
  type MenuItemRecord,
  type MenuItemTranslation,
} from '@/lib/types';

export const runtime = 'nodejs';

const bulkItemSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(''),
  price: z.coerce.number().min(1).max(50000),
  isVeg: z.boolean().default(true),
  tags: z.array(z.string().trim().min(1).max(30)).max(6).default([]),
  aiDescription: z.boolean().default(true),
});

const bulkCreateSchema = z.object({
  items: z.array(bulkItemSchema).min(1).max(30),
});

const TARGET_LANGS: LangCode[] = ['te', 'kn', 'hi', 'ta'];

async function batchTranslateItems(params: {
  db: FirebaseFirestore.Firestore;
  userId: string;
  items: Array<z.infer<typeof bulkItemSchema>>;
}): Promise<{
  perItemTranslations: Array<Partial<Record<LangCode, MenuItemTranslation>>>;
  warning?: string;
}> {
  const { db, userId, items } = params;
  const fallback = items.map((it) => ({
    en: { name: it.name, description: it.description },
  }));

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      perItemTranslations: fallback,
      warning: 'All dishes saved. Multi-language auto-translation skipped (Gemini key not configured).',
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
        perItemTranslations: fallback,
        warning: 'Dishes saved without auto-translation because the daily AI limit was reached.',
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
        'Translate each Indian food truck menu item into Telugu (te), Kannada (kn), Hindi (hi), and Tamil (ta). Return ONLY valid JSON: {"items": [{"te":{"name":"...","description":"..."},"kn":{...},"hi":{...},"ta":{...}}]} matching the exact input array length and order.',
      userPrompt: JSON.stringify({
        languages: langLabels,
        items: items.map((i) => ({ name: i.name, description: i.description })),
      }),
      temperature: 0.2,
      jsonMode: true,
    });

    const parsed = JSON.parse(raw) as {
      items?: Array<Record<string, { name?: string; description?: string }>>;
    };
    const translatedArr = Array.isArray(parsed?.items) ? parsed.items : [];

    const result = items.map((item, idx) => {
      const base: Partial<Record<LangCode, MenuItemTranslation>> = {
        en: { name: item.name, description: item.description },
      };
      const row = translatedArr[idx];
      if (row && typeof row === 'object') {
        for (const code of TARGET_LANGS) {
          const entry = row[code];
          if (entry && typeof entry.name === 'string' && entry.name.trim()) {
            base[code] = {
              name: entry.name.trim().slice(0, 120),
              description:
                typeof entry.description === 'string'
                  ? entry.description.trim().slice(0, 400)
                  : '',
            };
          }
        }
      }
      return base;
    });

    return { perItemTranslations: result };
  } catch (err) {
    console.warn('[OwnerMenuBulk] Translation skipped:', err instanceof Error ? err.message : 'err');
    return {
      perItemTranslations: fallback,
      warning: 'Dishes saved. Automatic translations could not be generated right now.',
    };
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = bulkCreateSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid menu list.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const { perItemTranslations, warning } = await batchTranslateItems({
      db,
      userId: session.userId,
      items: parsed.data.items,
    });

    const batch = db.batch();
    const now = Date.now();
    const savedItems: MenuItemRecord[] = [];

    parsed.data.items.forEach((input, idx) => {
      const ref = db.collection('menus').doc();
      const record = {
        truckId: session.truckId!,
        name: input.name,
        description: input.description,
        price: Math.round(input.price),
        isVeg: input.isVeg,
        isAvailable: true,
        tags: input.tags,
        imageId: null,
        imageAiGenerated: false,
        aiDescription: input.aiDescription,
        translations: perItemTranslations[idx],
        createdAt: now + idx,
        updatedAt: now + idx,
      };
      batch.set(ref, record);
      savedItems.push({ id: ref.id, ...record });
    });

    await batch.commit();

    return NextResponse.json(
      {
        items: savedItems.reverse(),
        count: savedItems.length,
        warning: warning || null,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[OwnerMenuBulk] POST error:', err);
    return NextResponse.json(
      { error: 'Unable to save imported menu items.' },
      { status: 500 }
    );
  }
}
