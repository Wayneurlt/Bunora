import Decimal from 'decimal.js';

/**
 * The single sale-line calculation used by the till (to show totals) and by
 * the API (to record them), so the cashier always sees the exact amounts that
 * will be posted. Decimal arithmetic, half-up rounding to the cent per line.
 */
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const cents = (v: Decimal.Value) => new D(v).toDecimalPlaces(2, D.ROUND_HALF_UP);

export interface LineInput {
  quantity: string | number;
  unitPrice: string | number;
  discount?: string | number;
  /** VAT rate in percent, e.g. 16. */
  taxRate: string | number;
  pricesIncludeTax: boolean;
}

export interface LineAmounts {
  /** quantity × unit price, before discount. */
  gross: string;
  discount: string;
  /** Excluding VAT, after discount. */
  net: string;
  tax: string;
  /** What the customer pays for the line. */
  total: string;
}

export function priceLine(l: LineInput): LineAmounts {
  const gross = cents(new D(l.quantity).times(l.unitPrice));
  const discount = D.min(cents(l.discount ?? 0), gross);
  const after = gross.minus(discount);
  const rate = new D(l.taxRate);
  let net: Decimal;
  let tax: Decimal;
  if (l.pricesIncludeTax) {
    tax = rate.isZero() ? new D(0) : cents(after.times(rate).div(rate.plus(100)));
    net = after.minus(tax);
  } else {
    net = after;
    tax = cents(net.times(rate).div(100));
  }
  return { gross: gross.toFixed(2), discount: discount.toFixed(2), net: net.toFixed(2), tax: tax.toFixed(2), total: net.plus(tax).toFixed(2) };
}

export interface SaleTotals { subtotal: string; discount: string; net: string; tax: string; total: string }

export function sumLines(lines: LineAmounts[]): SaleTotals {
  const add = (k: keyof LineAmounts) => lines.reduce((s, l) => s.plus(l[k]), new D(0)).toFixed(2);
  return { subtotal: add('gross'), discount: add('discount'), net: add('net'), tax: add('tax'), total: add('total') };
}

/** Discount as a percentage of the line's gross amount (0 when gross is 0). */
export function discountPercent(gross: string | number, discount: string | number): number {
  const g = new D(gross);
  return g.isZero() ? 0 : new D(discount).div(g).times(100).toNumber();
}

export interface TenderInput { method: string; amount: string | number }
export interface TenderResult {
  /** Amount applied to the sale per payment, same order as the input. */
  applied: string[];
  paid: string;
  due: string;
  change: string;
  /** A non-cash payment that is more than what is left to pay. */
  overpaid: boolean;
}

/**
 * Applies payments to a total: non-cash payments first (they cannot exceed
 * what is owed), then cash, whose surplus is change.
 */
export function applyTender(total: string | number, payments: TenderInput[]): TenderResult {
  let remaining = cents(total);
  const applied: Decimal[] = payments.map(() => new D(0));
  let change = new D(0);
  let overpaid = false;
  const order = payments.map((p, i) => ({ p, i })).sort((a, b) => Number(a.p.method === 'CASH') - Number(b.p.method === 'CASH'));
  for (const { p, i } of order) {
    const amt = cents(p.amount);
    if (p.method === 'CASH') {
      const use = D.min(amt, remaining);
      applied[i] = use;
      change = change.plus(amt.minus(use));
      remaining = remaining.minus(use);
    } else {
      if (amt.gt(remaining)) overpaid = true;
      const use = D.min(amt, remaining);
      applied[i] = use;
      remaining = remaining.minus(use);
    }
  }
  const paid = applied.reduce((s, a) => s.plus(a), new D(0));
  return { applied: applied.map((a) => a.toFixed(2)), paid: paid.toFixed(2), due: remaining.toFixed(2), change: change.toFixed(2), overpaid };
}

export type PriceChannel = 'RETAIL' | 'WHOLESALE' | 'DISTRIBUTOR';
type Price = string | number | null | undefined;
export interface PriceSource { retailPrice: Price; wholesalePrice?: Price; distributorPrice?: Price }
const FIELD = { RETAIL: 'retailPrice', WHOLESALE: 'wholesalePrice', DISTRIBUTOR: 'distributorPrice' } as const;
const has = (v: Price): v is string | number => v !== null && v !== undefined && v !== '';

/**
 * The list price of one selling unit for a channel. Product prices are per
 * base unit; a pack (carton, bale…) may set its own price, otherwise it is the
 * base price × the pack's conversion factor. Wholesale and distributor fall
 * back to retail when no price is set for them.
 */
export function channelPrice(product: PriceSource, unit: (PriceSource & { conversionFactor: string | number }) | null, channel: PriceChannel): string {
  const f = FIELD[channel];
  if (!unit) return cents(has(product[f]) ? product[f] : product.retailPrice ?? 0).toFixed(2);
  const factor = new D(unit.conversionFactor);
  const candidates: (Decimal | null)[] = [
    has(unit[f]) ? new D(unit[f]) : null,
    has(product[f]) ? new D(product[f]).times(factor) : null,
    has(unit.retailPrice) ? new D(unit.retailPrice) : null,
    new D(product.retailPrice ?? 0).times(factor),
  ];
  return cents(candidates.find((c) => c !== null)!).toFixed(2);
}
