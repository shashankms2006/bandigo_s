import bcrypt from 'bcryptjs';
import { evaluatePin, isValidPinFormat } from './pin-validation';

export { evaluatePin, isValidPinFormat } from './pin-validation';

const BCRYPT_COST = 12;

export async function hashPin(pin: string): Promise<string> {
  const check = evaluatePin(pin);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid PIN.');
  }
  return bcrypt.hash(pin, BCRYPT_COST);
}

export async function verifyPin(pin: string, hash: string): Promise<boolean> {
  if (!isValidPinFormat(pin) || !hash) {
    return false;
  }
  return bcrypt.compare(pin, hash);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function getFirstName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first || 'there';
}
