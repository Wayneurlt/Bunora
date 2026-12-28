import { z } from 'zod';
import { ALL_PERMISSIONS } from './permissions';

/* ------------------------------------------------------------------ */
/* Primitive helpers                                                   */
/* ------------------------------------------------------------------ */

/** Kenyan KRA PIN: one letter (A individual / P non-individual), nine digits, one letter. */
export const KRA_PIN_REGEX = /^[AP]\d{9}[A-Z]$/;

export function normaliseKraPin(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/** Normalises Kenyan mobile/landline numbers to +254XXXXXXXXX; leaves other formats untouched. */
export function normalisePhone(value: string): string {
  const digits = value.replace(/[\s\-()]/g, '');
  const m = digits.match(/^(?:\+?254|0)([17]\d{8})$/);
  return m ? `+254${m[1]}` : digits;
}

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const kraPinSchema = z
  .string()
  .transform(normaliseKraPin)
  .refine((v) => KRA_PIN_REGEX.test(v), 'Enter a valid KRA PIN, e.g. P051234567Q');

export const optionalKraPin = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? normaliseKraPin(v) : undefined))
  .refine((v) => v === undefined || KRA_PIN_REGEX.test(v), 'Enter a valid KRA PIN, e.g. P051234567Q');

export const phoneSchema = z
  .string()
  .trim()
  .min(1, 'Phone number is required')
  .transform(normalisePhone)
  .refine((v) => /^\+?\d{7,15}$/.test(v), 'Enter a valid phone number, e.g. 0712 345 678');

export const optionalPhone = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? normalisePhone(v.trim()) : undefined))
  .refine((v) => v === undefined || /^\+?\d{7,15}$/.test(v), 'Enter a valid phone number');

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));

export const optionalEmail = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : undefined))
  .refine((v) => v === undefined || z.email().safeParse(v).success, 'Enter a valid email address');

/** Monetary/quantity values travel as strings so no precision is lost to floating point. */
export const decimalString = (opts: { min?: number; scale?: number } = {}) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^-?\d+(\.\d+)?$/.test(v), 'Enter a valid number')
    .refine(
      (v) => opts.scale === undefined || (v.split('.')[1]?.length ?? 0) <= opts.scale,
      `Use at most ${opts.scale ?? 0} decimal places`,
    )
    .refine((v) => opts.min === undefined || Number(v) >= opts.min, `Must be at least ${opts.min}`);

export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128, 'Use at most 128 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Use both letters and numbers');

export const codeSchema = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(12, 'Use at most 12 characters')
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z0-9-]+$/.test(v), 'Use letters, numbers and dashes only');

export const idSchema = z.string().uuid();

/* ------------------------------------------------------------------ */
/* Enumerations                                                         */
/* ------------------------------------------------------------------ */

export const BUSINESS_TYPES = ['RETAIL', 'WHOLESALE', 'SUPERMARKET', 'DISTRIBUTOR', 'RETAIL_WHOLESALE'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  RETAIL: 'Retail shop',
  WHOLESALE: 'Wholesale business',
  SUPERMARKET: 'Supermarket / minimart',
  DISTRIBUTOR: 'Distributor',
  RETAIL_WHOLESALE: 'Retail & wholesale',
};

export const LOCATION_TYPES = ['SHOP_FLOOR', 'STORE', 'WAREHOUSE'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];
export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  SHOP_FLOOR: 'Shop floor',
  STORE: 'Store room',
  WAREHOUSE: 'Warehouse',
};

export const COSTING_METHODS = ['WEIGHTED_AVERAGE', 'FIFO'] as const;
export type CostingMethod = (typeof COSTING_METHODS)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/* ------------------------------------------------------------------ */
/* Auth                                                                 */
/* ------------------------------------------------------------------ */

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.input<typeof loginSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'Choose a password different from your current one',
    path: ['newPassword'],
  });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

/* ------------------------------------------------------------------ */
/* Onboarding                                                           */
/* ------------------------------------------------------------------ */

export const ownerAccountSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(120),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

export const businessProfileSchema = z.object({
  name: z.string().trim().min(2, 'Enter the business name').max(120),
  legalName: optionalText(160),
  businessType: z.enum(BUSINESS_TYPES),
  registrationNumber: optionalText(60),
  kraPin: optionalKraPin,
  vatRegistered: z.boolean().default(false),
  address: z.string().trim().min(2, 'Enter the business address').max(240),
  city: z.string().trim().min(2, 'Enter the town or city').max(80),
  phone: phoneSchema,
  email: emailSchema,
  currency: z.string().trim().length(3).toUpperCase().default('KES'),
  financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(1),
});
export type BusinessProfileInput = z.input<typeof businessProfileSchema>;

export const taxSetupSchema = z.object({
  pricesIncludeTax: z.boolean().default(true),
  standardVatRate: decimalString({ min: 0, scale: 2 }).refine((v) => Number(v) <= 100, 'Must be 100 or less').default('16'),
});

export const primaryBranchSchema = z.object({
  name: z.string().trim().min(2, 'Enter the branch name').max(80),
  code: codeSchema,
  address: optionalText(240),
  phone: optionalPhone,
});

export const registerBusinessSchema = z
  .object({
    owner: ownerAccountSchema,
    business: businessProfileSchema,
    tax: taxSetupSchema,
    branch: primaryBranchSchema,
  })
  .refine((v) => !v.business.vatRegistered || !!v.business.kraPin, {
    message: 'A VAT-registered business must provide its KRA PIN',
    path: ['business', 'kraPin'],
  });
export type RegisterBusinessInput = z.input<typeof registerBusinessSchema>;

/* ------------------------------------------------------------------ */
/* Branches & locations                                                 */
/* ------------------------------------------------------------------ */

export const branchSchema = z.object({
  name: z.string().trim().min(2, 'Enter the branch name').max(80),
  code: codeSchema,
  address: optionalText(240),
  city: optionalText(80),
  phone: optionalPhone,
  email: optionalEmail,
  isActive: z.boolean().default(true),
});
export type BranchInput = z.input<typeof branchSchema>;

export const locationSchema = z.object({
  name: z.string().trim().min(2, 'Enter the location name').max(80),
  code: codeSchema,
  type: z.enum(LOCATION_TYPES),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type LocationInput = z.input<typeof locationSchema>;

/* ------------------------------------------------------------------ */
/* Employees & roles                                                    */
/* ------------------------------------------------------------------ */

const permissionEnum = z.enum(ALL_PERMISSIONS as [string, ...string[]]);

const employeeBase = {
  fullName: z.string().trim().min(2, 'Enter the full name').max(120),
  email: emailSchema,
  phone: optionalPhone,
  jobTitle: optionalText(80),
  roleIds: z.array(idSchema).min(1, 'Assign at least one role'),
  allBranches: z.boolean().default(false),
  branchIds: z.array(idSchema).default([]),
};

const branchAccessRule = (v: { allBranches?: boolean; branchIds?: string[] }) =>
  v.allBranches || (v.branchIds?.length ?? 0) > 0;
const branchAccessMessage = { message: 'Assign at least one branch or grant access to all branches', path: ['branchIds'] };

export const employeeCreateSchema = z
  .object({ ...employeeBase, temporaryPassword: passwordSchema })
  .refine(branchAccessRule, branchAccessMessage);
export type EmployeeCreateInput = z.input<typeof employeeCreateSchema>;

export const employeeUpdateSchema = z.object(employeeBase).refine(branchAccessRule, branchAccessMessage);
export type EmployeeUpdateInput = z.input<typeof employeeUpdateSchema>;

export const employeeStatusSchema = z.object({ status: z.enum(USER_STATUSES) });

export const resetPasswordSchema = z.object({ temporaryPassword: passwordSchema });

export const permissionOverridesSchema = z.object({
  overrides: z.array(z.object({ permission: permissionEnum, effect: z.enum(['GRANT', 'DENY']) })).max(200),
});
export type PermissionOverridesInput = z.input<typeof permissionOverridesSchema>;

export const roleSchema = z.object({
  name: z.string().trim().min(2, 'Enter the role name').max(60),
  description: optionalText(240),
  permissions: z.array(permissionEnum).min(1, 'Select at least one permission'),
});
export type RoleInput = z.input<typeof roleSchema>;

/* ------------------------------------------------------------------ */
/* Settings                                                             */
/* ------------------------------------------------------------------ */

export const businessSettingsSchema = z.object({
  pricesIncludeTax: z.boolean(),
  inventoryCostingMethod: z.enum(COSTING_METHODS),
  allowNegativeStock: z.boolean(),
  defaultReorderLevel: decimalString({ min: 0, scale: 4 }),
  maxDiscountPercent: decimalString({ min: 0, scale: 2 }).refine((v) => Number(v) <= 100, 'Must be 100 or less'),
  allowCreditSales: z.boolean(),
  requireJournalApproval: z.boolean(),
  receiptFooter: optionalText(400),
  invoiceTerms: optionalText(1000),
  /** Monthly sales goal for the dashboard gauge. Blank = no goal. */
  monthlySalesTarget: z
    .union([decimalString({ min: 0, scale: 2 }), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === null || v === undefined ? undefined : v)),
});
export type BusinessSettingsInput = z.input<typeof businessSettingsSchema>;

export const documentSequenceSchema = z.object({
  prefix: z.string().trim().max(12).regex(/^[A-Z0-9\-/]*$/i, 'Use letters, numbers, dashes and slashes'),
  nextNumber: z.coerce.number().int().min(1),
  padding: z.coerce.number().int().min(1).max(10),
});

/* ------------------------------------------------------------------ */
/* Platform administration                                              */
/* ------------------------------------------------------------------ */

export const businessStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: optionalText(240),
});
