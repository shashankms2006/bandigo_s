import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { AiError, generateDishImageBytes } from '@/lib/ai/gemini';
import { compressAndStoreDishImage } from '@/lib/ai/image-store';
import { consumeAiQuota } from '@/lib/ai/limits';

export const runtime = 'nodejs';

const dishPhotoSchema = z.object({
  dishName: z.string().trim().min(2, 'Enter a dish name first.').max(80),
  description: z.string().trim().max(260).optional().default(''),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = dishPhotoSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid dish info.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const quota = await consumeAiQuota({
      db,
      userId: session.userId,
      role: session.role,
      kind: 'image',
    });
    if (!quota.allowed) {
      return NextResponse.json(
        { error: quota.error, allowUploadFallback: true },
        { status: 429 }
      );
    }

    const { dishName, description } = parsed.data;
    const prompt = [
      `Appetizing close-up Indian street food photography of ${dishName}.`,
      description ? `Style details: ${description}.` : '',
      'Warm natural daylight, served neatly on a street-food plate or bowl, realistic textures, shallow depth of field, no text, no watermark, no logos.',
    ]
      .filter(Boolean)
      .join(' ');

    const generated = await generateDishImageBytes(prompt);
    const stored = await compressAndStoreDishImage({
      db,
      truckId: session.truckId!,
      ownerId: session.userId,
      inputBuffer: generated.bytes,
      aiGenerated: true,
    });

    return NextResponse.json(stored, { status: 201 });
  } catch (err) {
    if (err instanceof AiError) {
      if (err.code === 'quota_exceeded' || err.code === 'rate_limited') {
        return NextResponse.json(
          {
            error: 'Image generation needs a paid Gemini plan. Upload a photo instead.',
            allowUploadFallback: true,
          },
          { status: 402 }
        );
      }
      return NextResponse.json(
        { error: err.message, allowUploadFallback: true },
        { status: err.status }
      );
    }
    console.error('[AI DishPhoto] Error:', err);
    return NextResponse.json(
      {
        error: 'Could not generate dish photo right now. Upload a photo instead.',
        allowUploadFallback: true,
      },
      { status: 500 }
    );
  }
}
