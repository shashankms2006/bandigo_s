import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { AiError, generateTextFromImage } from '@/lib/ai/gemini';
import { consumeAiQuota } from '@/lib/ai/limits';

export const runtime = 'nodejs';

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface ExtractedMenuItem {
  name: string;
  price: number;
  description: string;
  isVeg: boolean;
  tags: string[];
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Please upload a photo of your menu board or card.' },
        { status: 400 }
      );
    }

    if (file.type && !ALLOWED_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: 'Only JPG, PNG, or WebP menu images are supported.' },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Menu photo must be smaller than 6 MB.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const quota = await consumeAiQuota({
      db,
      userId: session.userId,
      role: session.role,
      kind: 'text',
    });
    if (!quota.allowed) {
      return NextResponse.json({ error: quota.error }, { status: 429 });
    }

    const inputBuffer = Buffer.from(await file.arrayBuffer());
    const normalized = await sharp(inputBuffer)
      .rotate()
      .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 84 })
      .toBuffer();

    const rawJson = await generateTextFromImage({
      systemInstruction: [
        'You extract structured dishes from an Indian food-truck or restaurant menu photo.',
        'Return ONLY valid JSON matching: {"items": [{"name": string, "price": number, "description": string, "isVeg": boolean, "tags": string[]}]}.',
        'Rules:',
        '- Extract every visible dish name and its numeric price in INR (integer). If a dish has no visible price, estimate a sensible default or 50.',
        '- Keep description concise (under 140 characters). If none is printed on the photo, write a short appetizing 1-sentence description.',
        '- Infer isVeg accurately (true for veg dishes, false for chicken/egg/mutton/fish/prawns).',
        '- Provide 1 to 3 short tags (e.g. "Spicy", "Crispy", "House Special").',
        '- Return at most 30 items.',
      ].join('\n'),
      userPrompt: 'Extract all dishes, prices, veg/non-veg status, and descriptions from this menu image.',
      imageBase64: normalized.toString('base64'),
      mimeType: 'image/jpeg',
      temperature: 0.15,
      jsonMode: true,
    });

    const parsed = JSON.parse(rawJson) as { items?: unknown };
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];

    const items: ExtractedMenuItem[] = rawItems
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((item) => {
        const name = String(item.name || '').trim().slice(0, 80);
        const numPrice = Number(item.price);
        const price =
          Number.isFinite(numPrice) && numPrice >= 1 && numPrice <= 50000
            ? Math.round(numPrice)
            : 50;
        const description = String(item.description || '').trim().slice(0, 260);
        const isVeg = typeof item.isVeg === 'boolean' ? item.isVeg : true;
        const tags = Array.isArray(item.tags)
          ? item.tags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .map((t) => t.trim().slice(0, 28))
              .slice(0, 3)
          : [];
        return { name, price, description, isVeg, tags };
      })
      .filter((item) => item.name.length >= 2)
      .slice(0, 30);

    if (items.length === 0) {
      return NextResponse.json(
        { error: 'No dishes could be read from that image. Try a clearer photo or paste items manually.' },
        { status: 422 }
      );
    }

    return NextResponse.json({
      items,
      aiGenerated: true,
    });
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[AI MenuFromImage] Error:', err);
    return NextResponse.json(
      { error: 'Could not read menu photo right now. Please try again or enter dishes manually.' },
      { status: 500 }
    );
  }
}
