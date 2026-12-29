import type { Firestore } from 'firebase-admin/firestore';
import type { UserRole } from '@/lib/types';

function readIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export type AiKind = 'text' | 'image';

export function getUserAiDailyLimit(role: UserRole, kind: AiKind): number {
  if (kind === 'image') {
    return role === 'owner' || role === 'all_in_one'
      ? readIntEnv('AI_OWNER_IMAGE_DAILY_LIMIT', 5)
      : 0;
  }
  if (role === 'customer') {
    return readIntEnv('AI_CUSTOMER_TEXT_DAILY_LIMIT', 20);
  }
  return readIntEnv('AI_OWNER_TEXT_DAILY_LIMIT', 30);
}

export function getGlobalAiDailyCap(kind: AiKind): number {
  return kind === 'image'
    ? readIntEnv('AI_GLOBAL_IMAGE_DAILY_CAP', 100)
    : readIntEnv('AI_GLOBAL_TEXT_DAILY_CAP', 500);
}

export async function consumeAiQuota(params: {
  db: Firestore;
  userId: string;
  role: UserRole;
  kind: AiKind;
}): Promise<{ allowed: boolean; error?: string; remaining?: number }> {
  const { db, userId, role, kind } = params;
  const userLimit = getUserAiDailyLimit(role, kind);
  if (userLimit <= 0) {
    return { allowed: false, error: 'This AI feature is not available for your role.' };
  }

  const globalCap = getGlobalAiDailyCap(kind);
  const dateKey = new Date().toISOString().slice(0, 10);

  const userRef = db.collection('aiUsage').doc(`user_${userId}_${kind}_${dateKey}`);
  const globalRef = db.collection('aiUsage').doc(`global_${kind}_${dateKey}`);

  return db.runTransaction(async (tx) => {
    const [userDoc, globalDoc] = await Promise.all([tx.get(userRef), tx.get(globalRef)]);
    const userCount = userDoc.exists ? Number(userDoc.data()?.count || 0) : 0;
    const globalCount = globalDoc.exists ? Number(globalDoc.data()?.count || 0) : 0;

    if (globalCount >= globalCap) {
      return {
        allowed: false,
        error: 'AI service daily limit reached. Please try again tomorrow.',
      };
    }

    if (userCount >= userLimit) {
      return {
        allowed: false,
        error: `You have reached today's ${kind} AI limit (${userLimit}). Try again tomorrow.`,
      };
    }

    const now = Date.now();
    tx.set(userRef, { userId, kind, dateKey, count: userCount + 1, updatedAt: now });
    tx.set(globalRef, { kind, dateKey, count: globalCount + 1, updatedAt: now });

    return { allowed: true, remaining: userLimit - (userCount + 1) };
  });
}
