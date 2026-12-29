import { z } from 'zod';
import { isValidStaffName, normalizeStaffName } from './name';
import { evaluatePassword } from './password-validation';
import { normalizeIndianPhone } from './phone';
import { isValidTruckCodeFormat, isValidTruckName, normalizeTruckCode, normalizeTruckName } from './truck-validation';

export const userRoleSchema = z.enum(['customer', 'owner', 'cashier', 'cook', 'all_in_one']);
export const staffRoleSchema = z.enum(['owner', 'cashier', 'cook', 'all_in_one']);
export const langCodeSchema = z.enum(['en', 'te', 'kn', 'hi', 'ta']);

export const phoneStringSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    try {
      return normalizeIndianPhone(val);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please enter a valid 10-digit +91 mobile number.',
      });
      return z.NEVER;
    }
  });

export const staffNameSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    if (!isValidStaffName(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter 2 to 40 characters using letters, spaces, and dots only.',
      });
      return z.NEVER;
    }
    return normalizeStaffName(val);
  });

export const passwordSchema = z
  .string()
  .superRefine((val, ctx) => {
    const check = evaluatePassword(val);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.error || 'Invalid password.',
      });
    }
  });

export const sendOtpSchema = z.object({
  phone: phoneStringSchema,
  purpose: z.enum(['signup', 'reset', 'phone_change']),
  role: userRoleSchema.optional(),
});

export const verifyOtpSchema = z.object({
  phone: phoneStringSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'Enter all 6 digits of your verification code.'),
  purpose: z.enum(['signup', 'reset']),
});

export const loginSchema = z.object({
  phone: phoneStringSchema,
  password: z.string().min(1, 'Enter your password.').max(100),
  role: userRoleSchema,
  rememberMe: z.boolean().optional(),
});

export const registerSchema = z
  .object({
    role: userRoleSchema,
    name: staffNameSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
    truckName: z.string().optional(),
    truckCode: z.string().optional(),
    rememberMe: z.boolean().optional(),
    preferredLanguage: langCodeSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
    if (data.role === 'owner' || data.role === 'all_in_one') {
      if (!data.truckName || !isValidTruckName(data.truckName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['truckName'],
          message: 'Enter a truck name between 2 and 50 characters.',
        });
      }
    }
    if (data.role === 'cashier' || data.role === 'cook') {
      const code = normalizeTruckCode(data.truckCode || '');
      if (!isValidTruckCodeFormat(code)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['truckCode'],
          message: 'Enter a valid truck code (e.g. BG-4F7K2).',
        });
      }
    }
  });

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

export const createStaffSchema = z.object({
  name: z
    .string()
    .optional()
    .transform((val, ctx) => {
      const trimmed = (val || '').trim();
      if (!trimmed) return '';
      if (!isValidStaffName(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Name must be 2 to 40 characters using letters, spaces, and dots only.',
        });
        return z.NEVER;
      }
      return normalizeStaffName(trimmed);
    }),
  phone: phoneStringSchema,
  role: z.enum(['cashier', 'cook', 'all_in_one']),
});

export const updateStaffSchema = z.object({
  status: z.enum(['active', 'disabled']).optional(),
  role: z.enum(['cashier', 'cook', 'all_in_one']).optional(),
  name: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return undefined;
      const trimmed = val.trim();
      if (!trimmed) return '';
      if (!isValidStaffName(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Name must be 2 to 40 characters using letters, spaces, and dots only.',
        });
        return z.NEVER;
      }
      return normalizeStaffName(trimmed);
    }),
});

export const updateLanguageSchema = z.object({
  preferredLanguage: langCodeSchema,
});

export { normalizeTruckCode, normalizeTruckName };
