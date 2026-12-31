import { Body, Controller, Get, HttpStatus, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  addDays, addMonths, platformPlanSchema, subscriptionPaymentSchema, subscriptionSchema, voidSubscriptionPaymentSchema,
  type SubscriptionPaymentMethod, type SubscriptionState,
} from '@bunora/shared';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import { Ctx, PlatformAdminOnly } from '../../common/auth/decorators';
import type { AuthContext } from '../../common/auth/auth-context';
import { ZodPipe } from '../../common/http/zod.pipe';
import { BusinessRuleError, Conflict, NotFound } from '../../common/http/errors';
import { dateOf, platformToday, subscriptionView, ymdOf } from './platform-util';

type PlanBody = { name: string; monthlyPrice: string; description?: string; isActive: boolean };
type PaymentBody = { amount: string; months: number; paidAt: string; method: SubscriptionPaymentMethod; reference?: string };

const PAYMENT_SELECT = {
  id: true, amount: true, months: true, paidAt: true, coversFrom: true, coversTo: true, method: true, reference: true,
  recordedById: true, createdAt: true, voidedAt: true, voidedById: true, voidReason: true,
  plan: { select: { id: true, name: true } },
} satisfies Prisma.SubscriptionPaymentSelect;

/**
 * Plans, trials and subscription payments for business accounts. Payments are entered by hand by a
 * platform administrator after the money has been received; Bunora never collects or requests money
 * from a payment service. A payment is never edited: a mistake is voided with a reason.
 */
@Controller('platform')
@PlatformAdminOnly()
export class PlatformBillingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* ---------------- Plans ---------------- */

  @Get('plans')
  async plans() {
    const plans = await this.prisma.platformPlan.findMany({ orderBy: [{ isActive: 'desc' }, { monthlyPrice: 'asc' }], include: { _count: { select: { subscriptions: true } } } });
    return plans.map(({ _count, ...p }) => ({ ...p, monthlyPrice: p.monthlyPrice.toFixed(2), businessCount: _count.subscriptions }));
  }

  @Post('plans')
  async createPlan(@Ctx() ctx: AuthContext, @Body(new ZodPipe(platformPlanSchema)) body: PlanBody) {
    await this.assertPlanNameFree(body.name);
    return this.prisma.tx(async (tx) => {
      const plan = await tx.platformPlan.create({ data: { name: body.name, monthlyPrice: body.monthlyPrice, description: body.description ?? null, isActive: body.isActive } });
      await this.audit.log(ctx, { action: 'platform.plan_created', entityType: 'PlatformPlan', entityId: plan.id, summary: `Created plan ${plan.name} at ${plan.monthlyPrice.toFixed(2)} a month`, after: body }, tx);
      return { ...plan, monthlyPrice: plan.monthlyPrice.toFixed(2) };
    });
  }

  /** A price change applies to payments recorded from now on; payments already recorded keep their amounts. */
  @Put('plans/:id')
  async updatePlan(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(platformPlanSchema)) body: PlanBody) {
    const before = await this.prisma.platformPlan.findUnique({ where: { id } });
    if (!before) throw new NotFound('Plan');
    if (before.name.toLowerCase() !== body.name.toLowerCase()) await this.assertPlanNameFree(body.name);
    return this.prisma.tx(async (tx) => {
      const plan = await tx.platformPlan.update({ where: { id }, data: { name: body.name, monthlyPrice: body.monthlyPrice, description: body.description ?? null, isActive: body.isActive } });
      await this.audit.log(ctx, {
        action: 'platform.plan_updated', entityType: 'PlatformPlan', entityId: id, summary: `Updated plan ${plan.name}`,
        before: { name: before.name, monthlyPrice: before.monthlyPrice.toFixed(2), isActive: before.isActive }, after: body,
      }, tx);
      return { ...plan, monthlyPrice: plan.monthlyPrice.toFixed(2) };
    });
  }

  private async assertPlanNameFree(name: string) {
    const clash = await this.prisma.platformPlan.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
    if (clash) throw new Conflict('A plan with that name already exists.', 'DUPLICATE_PLAN', { fieldErrors: { name: 'A plan with that name already exists.' } });
  }

  /* ---------------- One business ---------------- */

  @Get('businesses/:id/subscription')
  async subscription(@Param('id', ParseUUIDPipe) id: string) {
    const business = await this.prisma.business.findUnique({
      where: { id },
      select: { id: true, subscription: { include: { plan: true } }, subscriptionPayments: { select: PAYMENT_SELECT, orderBy: [{ createdAt: 'desc' }] } },
    });
    if (!business) throw new NotFound('Business');
    const ids = [...new Set(business.subscriptionPayments.flatMap((p) => [p.recordedById, p.voidedById]).filter((v): v is string => !!v))];
    const people = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    const name = new Map(people.map((p) => [p.id, p.fullName]));
    const latestLive = business.subscriptionPayments.find((p) => !p.voidedAt);
    return {
      ...subscriptionView(business.subscription),
      payments: business.subscriptionPayments.map((p) => ({
        id: p.id, amount: p.amount.toFixed(2), months: p.months, paidAt: ymdOf(p.paidAt), coversFrom: ymdOf(p.coversFrom), coversTo: ymdOf(p.coversTo),
        method: p.method, reference: p.reference, plan: p.plan, createdAt: p.createdAt,
        recordedBy: name.get(p.recordedById) ?? null,
        voidedAt: p.voidedAt, voidedBy: p.voidedById ? (name.get(p.voidedById) ?? null) : null, voidReason: p.voidReason,
        canVoid: p.id === latestLive?.id,
      })),
    };
  }

  @Put('businesses/:id/subscription')
  async setSubscription(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(subscriptionSchema)) body: { planId: string | null; trialEndsAt: string | null; notes?: string }) {
    const business = await this.prisma.business.findUnique({ where: { id }, select: { id: true, name: true, subscription: true } });
    if (!business) throw new NotFound('Business');
    let planName: string | null = null;
    if (body.planId) {
      const plan = await this.prisma.platformPlan.findUnique({ where: { id: body.planId } });
      if (!plan) throw new BusinessRuleError('INVALID_PLAN', 'Choose a plan.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { planId: 'Choose a plan.' } });
      if (!plan.isActive && plan.id !== business.subscription?.planId) {
        throw new BusinessRuleError('PLAN_RETIRED', 'That plan is no longer offered.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { planId: 'That plan is no longer offered.' } });
      }
      planName = plan.name;
    }
    const data = { planId: body.planId, trialEndsAt: body.trialEndsAt ? dateOf(body.trialEndsAt) : null, notes: body.notes ?? null };
    return this.prisma.tx(async (tx) => {
      const saved = await tx.businessSubscription.upsert({ where: { businessId: id }, create: { businessId: id, ...data }, update: data, include: { plan: true } });
      await this.audit.log({ userId: ctx.userId, businessId: id, ip: ctx.ip }, {
        action: 'platform.subscription_updated', entityType: 'Business', entityId: id,
        summary: `Plan set to ${planName ?? 'none'}${body.trialEndsAt ? `, trial until ${body.trialEndsAt}` : ''}`,
        before: business.subscription ? { planId: business.subscription.planId, trialEndsAt: ymdOf(business.subscription.trialEndsAt) } : null,
        after: { planId: body.planId, trialEndsAt: body.trialEndsAt },
      }, tx);
      return subscriptionView(saved);
    });
  }

  /**
   * Records money already received from the business. The months it covers start the day after the
   * current "paid until" date, or on the payment date when the business is not paid up.
   */
  @Post('businesses/:id/payments')
  async recordPayment(@Ctx() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(subscriptionPaymentSchema)) body: PaymentBody) {
    const today = platformToday();
    if (body.paidAt > today) {
      throw new BusinessRuleError('FUTURE_DATE', 'A payment cannot be dated in the future.', HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { paidAt: 'Choose today or an earlier date.' } });
    }
    return this.prisma.tx(async (tx) => {
      await this.lockBusiness(tx, id);
      const sub = await tx.businessSubscription.findUnique({ where: { businessId: id }, include: { plan: true, business: { select: { name: true } } } });
      if (!sub?.planId || !sub.plan) {
        if (!(await tx.business.findUnique({ where: { id }, select: { id: true } }))) throw new NotFound('Business');
        throw new BusinessRuleError('NO_PLAN', 'Put the business on a plan before recording a payment.');
      }
      const paidUntil = ymdOf(sub.paidUntil);
      const coversFrom = paidUntil && paidUntil >= body.paidAt ? addDays(paidUntil, 1) : body.paidAt;
      const coversTo = addDays(addMonths(coversFrom, body.months), -1);
      const payment = await tx.subscriptionPayment.create({
        data: {
          businessId: id, planId: sub.planId, amount: body.amount, months: body.months, paidAt: dateOf(body.paidAt),
          coversFrom: dateOf(coversFrom), coversTo: dateOf(coversTo), method: body.method, reference: body.reference ?? null, recordedById: ctx.userId,
        },
        select: PAYMENT_SELECT,
      });
      await tx.businessSubscription.update({ where: { businessId: id }, data: { paidUntil: dateOf(coversTo) } });
      await this.audit.log({ userId: ctx.userId, businessId: id, ip: ctx.ip }, {
        action: 'platform.payment_recorded', entityType: 'SubscriptionPayment', entityId: payment.id,
        summary: `Recorded payment of ${payment.amount.toFixed(2)} for ${body.months} month${body.months === 1 ? '' : 's'} (${coversFrom} to ${coversTo})`,
        after: { ...body, coversFrom, coversTo },
      }, tx);
      return { id: payment.id, coversFrom, coversTo, paidUntil: coversTo };
    });
  }

  /** Only the latest payment can be voided, so "paid until" always steps back to the payment before it. */
  @Post('businesses/:id/payments/:paymentId/void')
  async voidPayment(
    @Ctx() ctx: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body(new ZodPipe(voidSubscriptionPaymentSchema)) body: { reason: string },
  ) {
    return this.prisma.tx(async (tx) => {
      await this.lockBusiness(tx, id);
      const live = await tx.subscriptionPayment.findMany({ where: { businessId: id, voidedAt: null }, orderBy: { createdAt: 'desc' }, take: 2 });
      const payment = await tx.subscriptionPayment.findFirst({ where: { id: paymentId, businessId: id } });
      if (!payment) throw new NotFound('Payment');
      if (payment.voidedAt) throw new BusinessRuleError('ALREADY_VOIDED', 'This payment is already void.');
      if (live[0]?.id !== payment.id) throw new BusinessRuleError('NOT_LATEST', 'Only the latest payment can be voided. Void the later payments first.');
      await tx.subscriptionPayment.update({ where: { id: paymentId }, data: { voidedAt: new Date(), voidedById: ctx.userId, voidReason: body.reason } });
      const paidUntil = live[1]?.coversTo ?? null;
      await tx.businessSubscription.update({ where: { businessId: id }, data: { paidUntil } });
      await this.audit.log({ userId: ctx.userId, businessId: id, ip: ctx.ip }, {
        action: 'platform.payment_voided', entityType: 'SubscriptionPayment', entityId: paymentId,
        summary: `Voided payment of ${payment.amount.toFixed(2)}: ${body.reason}`,
        before: { paidUntil: ymdOf(payment.coversTo) }, after: { paidUntil: ymdOf(paidUntil), reason: body.reason },
      }, tx);
      return { ok: true, paidUntil: ymdOf(paidUntil) };
    });
  }

  private async lockBusiness(tx: Tx, businessId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`platform-billing:${businessId}`}))`;
  }

  /* ---------------- Across all businesses ---------------- */

  @Get('billing')
  async billing() {
    const today = platformToday();
    const monthStart = `${today.slice(0, 7)}-01`;
    const [y, m] = today.split('-').map(Number) as [number, number];
    const fromMonth = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10);

    const [businesses, received, recent] = await Promise.all([
      this.prisma.business.findMany({
        select: { id: true, name: true, email: true, phone: true, status: true, subscription: { include: { plan: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.$queryRaw<{ month: string; total: Prisma.Decimal; n: bigint }[]>`
        SELECT to_char("paidAt", 'YYYY-MM') AS month, sum(amount) AS total, count(*) AS n
        FROM subscription_payments WHERE "voidedAt" IS NULL AND "paidAt" >= ${fromMonth}::date
        GROUP BY 1`,
      this.prisma.subscriptionPayment.findMany({
        where: { voidedAt: null }, orderBy: { createdAt: 'desc' }, take: 10,
        select: { id: true, amount: true, months: true, paidAt: true, method: true, reference: true, business: { select: { id: true, name: true } } },
      }),
    ]);

    const counts: Record<SubscriptionState, number> = { NO_PLAN: 0, TRIAL: 0, PAID: 0, DUE_SOON: 0, OVERDUE: 0 };
    let paidUpValue = new Prisma.Decimal(0);
    const attention: { id: string; name: string; email: string; phone: string; state: SubscriptionState; plan: string | null; monthlyPrice: string | null; paidUntil: string | null; trialEndsAt: string | null; daysLate: number | null }[] = [];
    const trialsEnding: typeof attention = [];
    for (const b of businesses) {
      if (b.status !== 'ACTIVE') continue;
      const v = subscriptionView(b.subscription, today);
      counts[v.state]++;
      if ((v.state === 'PAID' || v.state === 'DUE_SOON') && b.subscription?.plan) paidUpValue = paidUpValue.plus(b.subscription.plan.monthlyPrice);
      const row = {
        id: b.id, name: b.name, email: b.email, phone: b.phone, state: v.state, plan: v.plan?.name ?? null, monthlyPrice: v.plan?.monthlyPrice ?? null,
        paidUntil: v.paidUntil, trialEndsAt: v.trialEndsAt, daysLate: null as number | null,
      };
      if (v.state === 'OVERDUE') {
        const lapsed = [v.paidUntil, v.trialEndsAt].filter((d): d is string => !!d).sort().at(-1);
        row.daysLate = lapsed ? Math.round((dateOf(today).getTime() - dateOf(lapsed).getTime()) / 86_400_000) : null;
        attention.push(row);
      } else if (v.state === 'DUE_SOON') attention.push(row);
      else if (v.state === 'TRIAL' && v.trialEndsAt && v.trialEndsAt <= addDays(today, 7)) trialsEnding.push(row);
    }
    attention.sort((a, b) => (a.state === b.state ? (b.daysLate ?? 0) - (a.daysLate ?? 0) : a.state === 'OVERDUE' ? -1 : 1));

    const byMonth = new Map(received.map((r) => [r.month, r]));
    const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7))
      .map((month) => ({ month, total: byMonth.get(month)?.total ? new Prisma.Decimal(byMonth.get(month)!.total).toFixed(2) : '0.00', count: Number(byMonth.get(month)?.n ?? 0) }));

    return {
      today,
      counts,
      paidUpMonthlyValue: paidUpValue.toFixed(2),
      receivedThisMonth: months.find((x) => x.month === monthStart.slice(0, 7))?.total ?? '0.00',
      months,
      attention,
      trialsEnding,
      recentPayments: recent.map((p) => ({ ...p, amount: p.amount.toFixed(2), paidAt: ymdOf(p.paidAt) })),
    };
  }
}
