import { z } from 'zod';
import { decimalString, optionalText, passwordSchema } from './validation';

/* ------------------------------------------------------------------ */
/* Platform administration                                            */
/*                                                                    */
/* Platform administrators look after the business accounts on        */
/* Bunora. They never see a business's sales, stock or books: only    */
/* account details, usage counts and their own subscription records.  */
/*                                                                    */
/* Subscription payments are recorded by hand by an administrator.    */
/* Nothing is sent to M-Pesa, a bank, a card processor or any other   */
/* payment service.                                                   */
/* ------------------------------------------------------------------ */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31');
const optionalYmd = z
  .union([ymd, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

/** A new platform administrator. They must change the temporary password at first sign-in. */
export const platformAdminSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter a name').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  temporaryPassword: passwordSchema,
});
export type PlatformAdminInput = z.input<typeof platformAdminSchema>;

export const platformAdminStatusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) });

/** A plan a business can be on. The price is what the business is asked to pay each month. */
export const platformPlanSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(60),
  monthlyPrice: decimalString({ min: 0, scale: 2 }),
  description: optionalText(240),
  isActive: z.boolean().optional().default(true),
});
export type PlatformPlanInput = z.input<typeof platformPlanSchema>;

/** A business's plan and trial. "Paid until" only moves when a payment is recorded. */
export const subscriptionSchema = z.object({
  planId: z.string().uuid().nullable(),
  trialEndsAt: optionalYmd,
  notes: optionalText(240),
});
export type SubscriptionInput = z.input<typeof subscriptionSchema>;

export const SUBSCRIPTION_PAYMENT_METHODS = ['MPESA', 'BANK_TRANSFER', 'CASH', 'CHEQUE', 'OTHER'] as const;
export type SubscriptionPaymentMethod = (typeof SUBSCRIPTION_PAYMENT_METHODS)[number];
export const SUBSCRIPTION_PAYMENT_METHOD_LABELS: Record<SubscriptionPaymentMethod, string> = {
  MPESA: 'M-Pesa',
  BANK_TRANSFER: 'Bank transfer',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
};

/** A payment received from a business, entered by hand. It extends "paid until" by the months it covers. */
export const subscriptionPaymentSchema = z.object({
  amount: decimalString({ min: 0, scale: 2 }).refine((v) => Number(v) > 0, 'Must be more than 0'),
  months: z.coerce.number().int().min(1, 'At least 1 month').max(36, 'At most 36 months'),
  paidAt: ymd,
  method: z.enum(SUBSCRIPTION_PAYMENT_METHODS),
  /** M-Pesa code, bank or cheque reference. */
  reference: optionalText(60),
});
export type SubscriptionPaymentInput = z.input<typeof subscriptionPaymentSchema>;

export const voidSubscriptionPaymentSchema = z.object({ reason: z.string().trim().min(5, 'Explain why').max(240) });

/** Where a business stands, worked out from its plan, trial and payments. */
export const SUBSCRIPTION_STATES = ['NO_PLAN', 'TRIAL', 'PAID', 'DUE_SOON', 'OVERDUE'] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];
export const SUBSCRIPTION_STATE_LABELS: Record<SubscriptionState, string> = {
  NO_PLAN: 'No plan',
  TRIAL: 'Trial',
  PAID: 'Paid',
  DUE_SOON: 'Due soon',
  OVERDUE: 'Overdue',
};

/**
 * Works out a business's subscription state on a given day (all dates as YYYY-MM-DD).
 * Paid through a date covers that whole day. "Due soon" is the last 7 days before it ends.
 */
export function subscriptionState(
  s: { planId: string | null; trialEndsAt: string | null; paidUntil: string | null } | null,
  today: string,
): SubscriptionState {
  if (!s || !s.planId) return 'NO_PLAN';
  if (s.paidUntil && s.paidUntil >= today) {
    return s.paidUntil <= addDays(today, 7) ? 'DUE_SOON' : 'PAID';
  }
  if (s.trialEndsAt && s.trialEndsAt >= today) return 'TRIAL';
  return 'OVERDUE';
}

/** Adds days to a YYYY-MM-DD date, in UTC. */
export function addDays(ymdDate: string, days: number): string {
  const d = new Date(`${ymdDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds calendar months to a YYYY-MM-DD date, keeping to the month's last day when needed (31 Jan + 1 = 28/29 Feb). */
export function addMonths(ymdDate: string, months: number): string {
  const [y, m, d] = ymdDate.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}
