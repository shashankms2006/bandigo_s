export function normalizeTruckCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidTruckCodeFormat(code: string): boolean {
  return /^BG-[A-Z0-9]{4,8}$/.test(normalizeTruckCode(code));
}

export function isValidTruckName(raw: string): boolean {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  return cleaned.length >= 2 && cleaned.length <= 50;
}

export function normalizeTruckName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}
