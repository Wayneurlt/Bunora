import { Prisma } from '../../generated/prisma/client';

/**
 * Decimal arithmetic for money and quantities. Never use JS numbers for these.
 * Prisma's Decimal is decimal.js under the hood.
 */
export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;
export type DecimalInput = Prisma.Decimal | string | number;

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

export const ZERO = new Decimal(0);

export function dec(value: DecimalInput | null | undefined): Decimal {
  if (value === null || value === undefined || value === '') return new Decimal(0);
  return value instanceof Decimal ? value : new Decimal(value);
}

/** Round to currency precision (2 dp, half-up). */
export function money(value: DecimalInput): Decimal {
  return dec(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Round a quantity to storage precision (4 dp). */
export function qty(value: DecimalInput): Decimal {
  return dec(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

/** Round a unit cost to storage precision (4 dp). */
export function unitCost(value: DecimalInput): Decimal {
  return dec(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

export function sum(values: Iterable<DecimalInput>): Decimal {
  let total = new Decimal(0);
  for (const v of values) total = total.plus(dec(v));
  return total;
}

/** Serialise for JSON responses as a fixed-point string. */
export function toMoneyString(value: DecimalInput | null | undefined): string {
  return money(dec(value)).toFixed(2);
}
