const TRIVIAL_PINS = new Set([
  '0000',
  '1111',
  '2222',
  '3333',
  '4444',
  '5555',
  '6666',
  '7777',
  '8888',
  '9999',
  '0123',
  '1234',
  '2345',
  '3456',
  '4567',
  '5678',
  '6789',
  '9876',
  '8765',
  '7654',
  '6543',
  '5432',
  '4321',
  '3210',
  '1212',
  '2121',
  '1122',
  '2211',
  '0101',
  '1010',
  '2580',
]);

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function evaluatePin(pin: string): { valid: boolean; error?: string } {
  if (!isValidPinFormat(pin)) {
    return { valid: false, error: 'PIN must be exactly 4 digits.' };
  }
  if (/^(\d)\1{3}$/.test(pin) || TRIVIAL_PINS.has(pin)) {
    return {
      valid: false,
      error: 'Choose a stronger 4-digit PIN (avoid 0000, 1234, or repeated digits).',
    };
  }
  return { valid: true };
}
