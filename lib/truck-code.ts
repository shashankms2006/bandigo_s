import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

export * from './truck-validation';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRandomTruckCode(): string {
  let suffix = '';
  for (let i = 0; i < 5; i++) {
    suffix += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  }
  return `BG-${suffix}`;
}

export async function generateUniqueTruckCode(db: Firestore): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateRandomTruckCode();
    const existing = await db
      .collection('trucks')
      .where('truckCode', '==', code)
      .limit(1)
      .get();
    if (existing.empty) {
      return code;
    }
  }
  throw new Error('Unable to generate a unique truck code.');
}
