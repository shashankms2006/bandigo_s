/**
 * Cleans and validates a staff member's full name:
 * - Trims leading/trailing whitespace and collapses internal spaces
 * - 2 to 40 characters
 * - Letters (Unicode), spaces, and dots only, with at least one letter
 */
const ALLOWED_NAME_REGEX = new RegExp('^[\\p{L}. ]+$', 'u');
const HAS_LETTER_REGEX = new RegExp('\\p{L}', 'u');

export function normalizeStaffName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function isValidStaffName(raw: string): boolean {
  const cleaned = normalizeStaffName(raw);
  if (cleaned.length < 2 || cleaned.length > 40) {
    return false;
  }
  return ALLOWED_NAME_REGEX.test(cleaned) && HAS_LETTER_REGEX.test(cleaned);
}
