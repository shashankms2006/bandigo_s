const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  'passw0rd',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty12',
  'qwerty123',
  'abc12345',
  'welcome1',
  'welcome123',
  'letmein1',
  'admin123',
  'iloveyou1',
  'bandigo1',
  'bandigo123',
  'india123',
]);

export interface PasswordEvaluation {
  valid: boolean;
  hasMinLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  notCommon: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'weak' | 'fair' | 'good' | 'strong';
  error?: string;
}

export function evaluatePassword(password: string): PasswordEvaluation {
  const hasMinLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const notCommon = !COMMON_PASSWORDS.has(password.toLowerCase().trim());

  let score = 0;
  if (hasMinLength) score += 1;
  if (hasLetter) score += 1;
  if (hasNumber) score += 1;
  if (
    hasMinLength &&
    hasLetter &&
    hasNumber &&
    notCommon &&
    (password.length >= 12 || /[^A-Za-z0-9]/.test(password))
  ) {
    score = 4;
  }

  const boundedScore = Math.min(4, score) as 0 | 1 | 2 | 3 | 4;

  const valid =
    hasMinLength && password.length <= 100 && hasLetter && hasNumber && notCommon;

  let error: string | undefined;
  if (!notCommon) {
    error = 'This password is too common. Choose a stronger one.';
  } else if (!hasMinLength) {
    error = 'Password must be at least 8 characters.';
  } else if (password.length > 100) {
    error = 'Password must be 100 characters or fewer.';
  } else if (!hasLetter || !hasNumber) {
    error = 'Password must include at least one letter and one number.';
  }

  const label: PasswordEvaluation['label'] =
    boundedScore >= 4
      ? 'strong'
      : boundedScore === 3
      ? 'good'
      : boundedScore === 2
      ? 'fair'
      : 'weak';

  return {
    valid,
    hasMinLength,
    hasLetter,
    hasNumber,
    notCommon,
    score: boundedScore,
    label,
    error,
  };
}
