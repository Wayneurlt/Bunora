import { Injectable } from '@nestjs/common';
import type { BusinessSettingsInput } from '@bunora/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../common/audit.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { NotFound } from '../../common/http/errors';
import { SEQUENCE_DEFAULTS } from '../../common/sequence.service';
import { deleteUpload, isRemoteUpload, resolveUpload, storeUpload } from '../../common/uploads';

export interface BusinessProfileUpdate {
  name: string; legalName?: string; businessType: 'RETAIL' | 'WHOLESALE' | 'SUPERMARKET' | 'DISTRIBUTOR' | 'RETAIL_WHOLESALE';
  registrationNumber?: string; kraPin?: string; vatRegistered: boolean; address: string; city: string; phone: string;
  email: string; currency: string; financialYearStartMonth: number;
}

@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getProfile(ctx: AuthContext) {
    const b = await this.prisma.business.findUniqueOrThrow({ where: { id: ctx.businessId }, include: { settings: true } });
    const { logoPath, ...rest } = b;
    return { ...rest, hasLogo: !!logoPath };
  }

  async updateProfile(ctx: AuthContext, input: BusinessProfileUpdate) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.business.findUniqueOrThrow({ where: { id: ctx.businessId } });
      const after = await tx.business.update({
        where: { id: ctx.businessId },
        data: { ...input, legalName: input.legalName ?? null, registrationNumber: input.registrationNumber ?? null, kraPin: input.kraPin ?? null },
      });
      await this.audit.log(ctx, { action: 'business.updated', entityType: 'Business', entityId: after.id, summary: 'Updated business profile', before, after }, tx);
      return after;
    });
  }

  async updateSettings(ctx: AuthContext, input: Required<BusinessSettingsInput>) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.businessSettings.findUniqueOrThrow({ where: { businessId: ctx.businessId } });
      const after = await tx.businessSettings.update({
        where: { businessId: ctx.businessId },
        data: { ...input, receiptFooter: input.receiptFooter ?? null, invoiceTerms: input.invoiceTerms ?? null, monthlySalesTarget: input.monthlySalesTarget ?? null },
      });
      await this.audit.log(ctx, { action: 'settings.updated', entityType: 'BusinessSettings', entityId: ctx.businessId, summary: 'Updated business settings', before, after }, tx);
      return after;
    });
  }

  async listSequences(ctx: AuthContext) {
    const rows = await this.prisma.documentSequence.findMany({ where: { businessId: ctx.businessId }, orderBy: { type: 'asc' } });
    return rows
      .filter((r) => SEQUENCE_DEFAULTS[r.type])
      .map((r) => ({ ...r, label: SEQUENCE_DEFAULTS[r.type].label, preview: `${r.prefix}${String(r.nextNumber).padStart(r.padding, '0')}` }));
  }

  async updateSequence(ctx: AuthContext, type: string, input: { prefix: string; nextNumber: number; padding: number }) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.documentSequence.findUnique({ where: { businessId_type: { businessId: ctx.businessId, type } } });
      if (!before) throw new NotFound('Numbering sequence');
      if (input.nextNumber < before.nextNumber) {
        // Lowering the counter could issue duplicate document numbers.
        input.nextNumber = before.nextNumber;
      }
      const after = await tx.documentSequence.update({ where: { id: before.id }, data: input });
      await this.audit.log(ctx, { action: 'settings.sequence_updated', entityType: 'DocumentSequence', entityId: after.id, summary: `Changed ${type} numbering`, before, after }, tx);
      return after;
    });
  }

  listTaxRates(ctx: AuthContext) {
    return this.prisma.taxRate.findMany({ where: { businessId: ctx.businessId }, orderBy: [{ isDefault: 'desc' }, { rate: 'desc' }] });
  }

  async uploadLogo(ctx: AuthContext, file: { buffer: Buffer; size: number } | undefined) {
    const stored = await storeUpload(ctx.businessId, file, { allowed: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 2 * 1024 * 1024, prefix: 'logo' });
    const before = await this.prisma.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { logoPath: true } });
    await this.prisma.business.update({ where: { id: ctx.businessId }, data: { logoPath: stored.ref } });
    await this.audit.log(ctx, { action: 'business.logo_updated', entityType: 'Business', entityId: ctx.businessId, summary: 'Uploaded a new logo' });
    if (before.logoPath) await deleteUpload(before.logoPath);
    return { ok: true };
  }

  /** Where the logo lives: a Vercel Blob URL, or a file on this server's disk. */
  async logoLocation(ctx: AuthContext): Promise<{ url: string } | { file: string }> {
    const b = await this.prisma.business.findUniqueOrThrow({ where: { id: ctx.businessId }, select: { logoPath: true } });
    if (!b.logoPath) throw new NotFound('Logo');
    return isRemoteUpload(b.logoPath) ? { url: b.logoPath } : { file: resolveUpload(b.logoPath) };
  }
}
