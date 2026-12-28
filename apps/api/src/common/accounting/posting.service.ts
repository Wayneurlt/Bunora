import { Global, HttpStatus, Injectable, Module } from '@nestjs/common';
import type { JournalSource } from '../../generated/prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import { BusinessRuleError } from '../http/errors';
import { SequenceService } from '../sequence.service';
import { dateOnly } from '../util/dates';
import { dec, money, sum, type DecimalInput } from '../util/money';

export interface PostingLine {
  /** A system account key from the chart of accounts template (e.g. 'inventory'), or an explicit account id. */
  account: { systemKey: string } | { id: string };
  debit?: DecimalInput;
  credit?: DecimalInput;
  description?: string;
  branchId?: string | null;
  customerId?: string | null;
  supplierId?: string | null;
}

export interface PostingRequest {
  businessId: string;
  branchId?: string | null;
  /** Accounting date, YYYY-MM-DD in the business's time zone. */
  date: string;
  description: string;
  source: JournalSource;
  sourceId: string;
  sourceNumber?: string;
  createdById?: string | null;
  approvedById?: string | null;
  lines: PostingLine[];
}

/**
 * Creates POSTED, balanced double-entry journals for business events
 * (stock movements, sales, purchases, payments…). Always called inside the
 * transaction that records the business event, so the document and its
 * journal commit or fail together. Posted journals are never edited; they
 * are corrected by reversal.
 */
@Injectable()
export class PostingService {
  constructor(private readonly sequences: SequenceService) {}

  async post(tx: Tx, req: PostingRequest) {
    // Merge and round; drop zero lines.
    const lines = req.lines
      .map((l) => ({ ...l, debit: money(dec(l.debit)), credit: money(dec(l.credit)) }))
      .filter((l) => !l.debit.isZero() || !l.credit.isZero());
    for (const l of lines) {
      if (l.debit.isNegative() || l.credit.isNegative() || (!l.debit.isZero() && !l.credit.isZero())) {
        throw new Error('Journal lines must have a positive debit or a positive credit, not both.');
      }
    }
    if (lines.length === 0) return null; // Nothing of value to record (e.g. zero-cost stock).
    const totalDebit = sum(lines.map((l) => l.debit));
    const totalCredit = sum(lines.map((l) => l.credit));
    if (!totalDebit.equals(totalCredit)) {
      throw new Error(`Unbalanced journal for ${req.source} ${req.sourceNumber ?? req.sourceId}: debit ${totalDebit} ≠ credit ${totalCredit}`);
    }

    const period = await this.openPeriod(tx, req.businessId, req.date);

    const keys = [...new Set(lines.flatMap((l) => ('systemKey' in l.account ? [l.account.systemKey] : [])))];
    const ids = [...new Set(lines.flatMap((l) => ('id' in l.account ? [l.account.id] : [])))];
    const accounts = await tx.account.findMany({
      where: { businessId: req.businessId, OR: [{ systemKey: { in: keys } }, { id: { in: ids } }] },
      select: { id: true, systemKey: true, isActive: true },
    });
    const byKey = new Map(accounts.filter((a) => a.systemKey).map((a) => [a.systemKey!, a.id]));
    const byId = new Set(accounts.map((a) => a.id));
    const resolve = (a: PostingLine['account']) => {
      const id = 'systemKey' in a ? byKey.get(a.systemKey) : byId.has(a.id) ? a.id : undefined;
      if (!id) throw new BusinessRuleError('ACCOUNT_MISSING', `The ledger account ${'systemKey' in a ? `“${a.systemKey}”` : a.id} is missing from the chart of accounts.`, HttpStatus.CONFLICT);
      return id;
    };

    const number = await this.sequences.next(tx, req.businessId, 'JOURNAL');
    return tx.journalEntry.create({
      data: {
        businessId: req.businessId,
        branchId: req.branchId ?? null,
        number,
        date: dateOnly(req.date),
        periodId: period.id,
        description: req.description.slice(0, 500),
        source: req.source,
        sourceId: req.sourceId,
        sourceNumber: req.sourceNumber,
        status: 'POSTED',
        totalDebit,
        totalCredit,
        createdById: req.createdById ?? null,
        approvedById: req.approvedById ?? null,
        postedAt: new Date(),
        lines: {
          create: lines.map((l, i) => ({
            businessId: req.businessId,
            accountId: resolve(l.account),
            lineNo: i + 1,
            description: l.description?.slice(0, 240),
            debit: l.debit,
            credit: l.credit,
            branchId: l.branchId === undefined ? req.branchId ?? null : l.branchId,
            customerId: l.customerId ?? null,
            supplierId: l.supplierId ?? null,
          })),
        },
      },
    });
  }

  /** The OPEN accounting period containing `date`. Locked/closed periods refuse postings. */
  async openPeriod(tx: Tx, businessId: string, ymd: string) {
    const d = dateOnly(ymd);
    const period = await tx.accountingPeriod.findFirst({ where: { businessId, startDate: { lte: d }, endDate: { gte: d } } });
    if (!period) {
      throw new BusinessRuleError('NO_ACCOUNTING_PERIOD', `There is no accounting period for ${ymd}. Open the financial year that contains this date first.`);
    }
    if (period.status !== 'OPEN') {
      throw new BusinessRuleError('PERIOD_LOCKED', `The accounting period ${period.name} is ${period.status.toLowerCase()}. Choose a date in an open period.`);
    }
    return period;
  }
}


@Global()
@Module({ providers: [PostingService], exports: [PostingService] })
export class PostingModule {}
