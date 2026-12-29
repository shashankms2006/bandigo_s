import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { AiError, generateText } from '@/lib/ai/gemini';
import { consumeAiQuota } from '@/lib/ai/limits';
import { SUPPORTED_LANGUAGES, type LangCode } from '@/lib/types';

export const runtime = 'nodejs';

const insightsRequestSchema = z.object({
  lang: z.enum(['en', 'te', 'kn', 'hi', 'ta']).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => ({}));
    const parsed = insightsRequestSchema.safeParse(raw);
    const targetLang: LangCode =
      (parsed.success ? parsed.data.lang : undefined) || session.preferredLanguage || 'en';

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

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startMs = startOfDay.getTime();

    // Load only anonymized aggregate data (no customer names, phones, or PII)
    const [menuSnap, ordersSnap] = await Promise.all([
      db.collection('menus').where('truckId', '==', session.truckId).get(),
      db.collection('orders').where('truckId', '==', session.truckId).get(),
    ]);

    const menuItems = menuSnap.docs.map((d) => d.data());
    const menuCount = menuItems.length;
    const vegCount = menuItems.filter((m) => Boolean(m.isVeg ?? true)).length;
    const nonVegCount = menuCount - vegCount;
    const avgPrice =
      menuCount > 0
        ? Math.round(
            menuItems.reduce((sum, m) => sum + Number(m.price || 0), 0) / menuCount
          )
        : 0;

    let ordersToday = 0;
    let itemsSold = 0;
    const hourBuckets: Record<number, number> = {};
    const dishSales: Record<string, number> = {};

    for (const doc of ordersSnap.docs) {
      const d = doc.data();
      const createdAt = Number(d.createdAt || 0);
      if (createdAt < startMs) continue;

      ordersToday += 1;
      const hour = new Date(createdAt).getHours();
      hourBuckets[hour] = (hourBuckets[hour] || 0) + 1;

      const orderItems = Array.isArray(d.items) ? d.items : [];
      for (const line of orderItems) {
        if (line && typeof line === 'object') {
          const qty = Math.max(1, Number((line as { quantity?: number }).quantity || 1));
          const dish = String((line as { name?: string }).name || '').trim().slice(0, 60);
          itemsSold += qty;
          if (dish) {
            dishSales[dish] = (dishSales[dish] || 0) + qty;
          }
        }
      }
    }

    const busiestHourEntry = Object.entries(hourBuckets).sort((a, b) => b[1] - a[1])[0];
    const busiestHour = busiestHourEntry ? `${busiestHourEntry[0]}:00` : null;

    const bestSellers = Object.entries(dishSales)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([dishName, count]) => ({ dishName, count }));

    const languageName =
      SUPPORTED_LANGUAGES.find((l) => l.code === targetLang)?.englishName || 'English';

    const aggregatePayload = {
      ordersToday,
      itemsSold,
      busiestHour,
      bestSellers,
      menuStats: {
        totalDishes: menuCount,
        vegDishes: vegCount,
        nonVegDishes: nonVegCount,
        averagePriceInr: avgPrice,
      },
    };

    const rawJson = await generateText({
      systemInstruction: `You are an assistant giving short, practical daily business insights to a street-food truck owner in ${languageName}. Use ONLY the anonymized aggregate metrics provided. Return ONLY valid JSON: {"insights": string[]} with 3 to 4 concise, friendly bullet strings (each under 140 characters). If ordersToday is 0, clearly mention 0 orders today and give actionable suggestions based on menuStats.`,
      userPrompt: JSON.stringify(aggregatePayload),
      temperature: 0.4,
      jsonMode: true,
    });

    const parsedAi = JSON.parse(rawJson) as { insights?: unknown };
    const insights = Array.isArray(parsedAi.insights)
      ? parsedAi.insights
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 220))
          .slice(0, 4)
      : [];

    if (insights.length === 0) {
      return NextResponse.json(
        { error: 'AI returned no summary bullets. Please try again.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      insights,
      aiGenerated: true,
      metrics: {
        ordersToday,
        itemsSold,
        busiestHour,
        menuCount,
      },
    });
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[AI Insights] Error:', err);
    return NextResponse.json(
      { error: 'Could not generate daily summary right now.' },
      { status: 500 }
    );
  }
}
