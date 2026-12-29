import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/cookies';
import { AiError, generateText } from '@/lib/ai/gemini';
import { consumeAiQuota } from '@/lib/ai/limits';
import { SUPPORTED_LANGUAGES, type LangCode } from '@/lib/types';

export const runtime = 'nodejs';

const translateRequestSchema = z.object({
  texts: z
    .array(z.string().trim().min(1).max(500))
    .min(1)
    .max(40),
  targetLang: z.enum(['en', 'te', 'kn', 'hi', 'ta']),
});

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
}

function getLangEnglishName(code: LangCode): string {
  return (
    SUPPORTED_LANGUAGES.find((l) => l.code === code)?.englishName || 'English'
  );
}

export async function POST(request: NextRequest) {
  try {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = token ? await verifySessionToken(token) : null;
    if (!session) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const raw = await request.json().catch(() => null);
    const parsed = translateRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid translation request.' },
        { status: 400 }
      );
    }

    const { texts, targetLang } = parsed.data;
    if (targetLang === 'en') {
      return NextResponse.json({
        translations: texts,
        cachedCount: texts.length,
        translatedCount: 0,
      });
    }

    const db = getAdminDb();
    const hashes = texts.map((t) => hashText(t));
    const docRefs = hashes.map((h) => db.collection('translations').doc(`${h}_${targetLang}`));
    const snapshots = await db.getAll(...docRefs);

    const results: Array<string | null> = snapshots.map((snap) =>
      snap.exists ? String(snap.data()?.translatedText || '') || null : null
    );

    const missingIndices: number[] = [];
    for (let i = 0; i < results.length; i++) {
      if (!results[i]) {
        missingIndices.push(i);
      }
    }

    if (missingIndices.length === 0) {
      return NextResponse.json({
        translations: results as string[],
        cachedCount: texts.length,
        translatedCount: 0,
      });
    }

    // Enforce per-user and global AI limits only when we actually need a Gemini call
    const quota = await consumeAiQuota({
      db,
      userId: session.userId,
      role: session.role,
      kind: 'text',
    });
    if (!quota.allowed) {
      return NextResponse.json(
        { error: quota.error, fallbackTexts: texts },
        { status: 429 }
      );
    }

    const missingTexts = missingIndices.map((idx) => texts[idx]);
    const languageName = getLangEnglishName(targetLang);

    const rawJson = await generateText({
      systemInstruction:
        'You are a translator for an Indian street-food truck app. Translate each item accurately into the requested language. Return ONLY a JSON array of translated strings in the exact same order and length as the input array.',
      userPrompt: JSON.stringify({
        targetLanguage: languageName,
        targetCode: targetLang,
        items: missingTexts,
      }),
      temperature: 0.2,
      jsonMode: true,
    });

    let translatedBatch: unknown;
    try {
      translatedBatch = JSON.parse(rawJson);
    } catch {
      throw new AiError('Unable to parse translation output.', 'provider_error', 502);
    }

    if (!Array.isArray(translatedBatch) || translatedBatch.length !== missingTexts.length) {
      throw new AiError('Translation response length mismatch.', 'provider_error', 502);
    }

    const batch = db.batch();
    const now = Date.now();
    missingIndices.forEach((origIdx, batchPos) => {
      const translated = String(translatedBatch[batchPos] || texts[origIdx]).trim();
      results[origIdx] = translated;
      batch.set(docRefs[origIdx], {
        sourceHash: hashes[origIdx],
        targetLang,
        translatedText: translated,
        createdAt: now,
      });
    });
    await batch.commit();

    return NextResponse.json({
      translations: results as string[],
      cachedCount: texts.length - missingIndices.length,
      translatedCount: missingIndices.length,
    });
  } catch (error) {
    if (error instanceof AiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('translate API error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Translation is temporarily unavailable.' },
      { status: 500 }
    );
  }
}
