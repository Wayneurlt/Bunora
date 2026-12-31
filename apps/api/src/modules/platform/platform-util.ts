import { subscriptionState } from '@bunora/shared';
import { localDateString } from '../../common/util/dates';

/** The platform works in Kenyan time. */
export const PLATFORM_TZ = 'Africa/Nairobi';

export function platformToday(): string {
  return localDateString(new Date(), PLATFORM_TZ);
}

/** A Postgres DATE column comes back as UTC midnight: read it as YYYY-MM-DD. */
export function ymdOf(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

/** A YYYY-MM-DD date stored in a DATE column. */
export function dateOf(ymd: string): Date {
  return new Date(`${ymd}T00:00:00Z`);
}

/** Subscription fields as sent to the browser, with the state worked out for today. */
export function subscriptionView(
  s: { planId: string | null; trialEndsAt: Date | null; paidUntil: Date | null; notes?: string | null; plan?: { id: string; name: string; monthlyPrice: unknown } | null } | null,
  today = platformToday(),
) {
  const view = s
    ? { planId: s.planId, plan: s.plan ? { id: s.plan.id, name: s.plan.name, monthlyPrice: String(s.plan.monthlyPrice) } : null, trialEndsAt: ymdOf(s.trialEndsAt), paidUntil: ymdOf(s.paidUntil), notes: s.notes ?? null }
    : { planId: null, plan: null, trialEndsAt: null, paidUntil: null, notes: null };
  return { ...view, state: subscriptionState(view, today) };
}
