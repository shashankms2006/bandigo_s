import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { AiError, generateText } from '@/lib/ai/gemini';
import { consumeAiQuota } from '@/lib/ai/limits';

export const runtime = 'nodejs';

const menuWriterSchema = z.object({
  dishName: z.string().trim().min(2, 'Enter a dish name first.').max(80),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = menuWriterSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid dish name.' },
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

    const dishName = parsed.data.dishName;
    const rawJson = await generateText({
      systemInstruction:
        'You write concise, appetizing Indian food-truck menu copy. Return ONLY valid JSON with fields: {"description": string (1-2 short appetizing sentences, max 160 characters), "isVeg": boolean, "tags": string[] (2 to 4 short tags like "Spicy", "Crispy", "House Special", "Street Style")}. Do not include prices or markdown.',
      userPrompt: `Dish name: ${dishName}`,
      temperature: 0.5,
      jsonMode: true,
    });

    let result: { description?: unknown; isVeg?: unknown; tags?: unknown };
    try {
      result = JSON.parse(rawJson);
    } catch {
      return NextResponse.json(
        { error: 'Could not format AI suggestion. Please try again.' },
        { status: 502 }
      );
    }

    const description =
      typeof result.description === 'string'
        ? result.description.trim().slice(0, 260)
        : '';
    const isVeg = typeof result.isVeg === 'boolean' ? result.isVeg : true;
    const tags = Array.isArray(result.tags)
      ? result.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 28))
          .slice(0, 4)
      : [];

    if (!description) {
      return NextResponse.json(
        { error: 'AI returned an empty description. Please try again.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      description,
      isVeg,
      tags,
      aiGenerated: true,
    });
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[AI MenuWriter] Error:', err);
    return NextResponse.json(
      { error: 'Could not generate dish details right now.' },
      { status: 500 }
    );
  }
}
