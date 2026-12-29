/**
 * Normalizes any Indian phone number input into strict E.164 format with no spaces: +91XXXXXXXXXX.
 * Throws an Error if the resulting number does not have exactly 10 national digits.
 */
export function normalizeIndianPhone(raw: string): string {
  const digitsOnly = raw.replace(/\D/g, '');

  let national10: string;
  if (digitsOnly.length === 10) {
    national10 = digitsOnly;
  } else if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    national10 = digitsOnly.slice(2);
  } else if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    national10 = digitsOnly.slice(1);
  } else {
    throw new Error('Phone number must be a valid 10-digit Indian mobile number.');
  }

  if (!/^\d{10}$/.test(national10)) {
    throw new Error('Phone number must contain exactly 10 digits after +91.');
  }

  return `+91${national10}`;
}

/**
 * Extracts up to 10 national digits from user input.
 */
export function extractTenDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  return digits.slice(0, 10);
}

/**
 * Formats 10 digits as "98765 43210".
 */
export function formatTenDigits(digits: string): string {
  const clean = digits.replace(/\D/g, '').slice(0, 10);
  if (clean.length <= 5) return clean;
  return `${clean.slice(0, 5)} ${clean.slice(5)}`;
}

/**
 * Formats an E.164 +91XXXXXXXXXX string for display as "+91 98765 43210".
 */
export function formatDisplayPhone(e164OrDigits: string): string {
  const digits = extractTenDigits(e164OrDigits);
  return `+91 ${formatTenDigits(digits)}`;
}

export function isValidIndianTenDigits(digits: string): boolean {
  return /^[6-9]\d{9}$/.test(digits);
}
