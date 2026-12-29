import { z } from 'zod';
import { decimalString, optionalText } from './validation';

/* ------------------------------------------------------------------ */
/* Expenses                                                           */
/*                                                                    */
/* Running costs such as rent, electricity, water and salaries. Each  */
/* expense is paid from a money account chosen by the user and posts  */
/* at once: Dr the category's expense account (+ Dr VAT Input when a  */
/* VAT-registered business was charged VAT) / Cr the money account.   */
/* Payments are recorded manually; nothing is sent to M-Pesa, banks   */
/* or any payment service.                                            */
/* ------------------------------------------------------------------ */

const uuid = z.string().uuid();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31');

export const expenseSchema = z
  .object({
    branchId: uuid,
    /** Day the expense was paid. Defaults to today; never in the future. */
    date: z
      .union([ymd, z.literal(''), z.null()])
      .optional()
      .transform((v) => (v ? v : undefined)),
    categoryId: uuid,
    description: z.string().trim().min(3, 'Say what the expense was for').max(240),
    /** Amount paid, VAT included. */
    amount: decimalString({ min: 0, scale: 2 }).refine((v) => Number(v) > 0, 'Must be more than 0'),
    /** VAT included in the amount, for VAT-registered businesses with a valid tax invoice. */
    vatAmount: decimalString({ min: 0, scale: 2 }).optional().default('0'),
    paidFromAccountId: uuid,
    /** M-Pesa code, receipt, cheque or bank reference. */
    reference: optionalText(60),
  })
  .refine((v) => Number(v.vatAmount) < Number(v.amount), { message: 'VAT must be less than the amount paid', path: ['vatAmount'] });
export type ExpenseInput = z.input<typeof expenseSchema>;

export const voidExpenseSchema = z.object({ reason: z.string().trim().min(5, 'Explain why the expense is being cancelled').max(240) });

export const expenseCategorySchema = z.object({ name: z.string().trim().min(2, 'Enter a name').max(80) });
export type ExpenseCategoryInput = z.input<typeof expenseCategorySchema>;
