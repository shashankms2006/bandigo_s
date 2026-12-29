import bcrypt from 'bcryptjs';
import { evaluatePassword } from './password-validation';

const BCRYPT_COST = 12;

export async function hashPassword(password: string): Promise<string> {
  const check = evaluatePassword(password);
  if (!check.valid) {
    throw new Error(check.error || 'Password does not meet security requirements.');
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) {
    return false;
  }
  return bcrypt.compare(password, hash);
}
