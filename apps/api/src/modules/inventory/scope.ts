import { HttpStatus } from '@nestjs/common';
import type { PrismaService, Tx } from '../../prisma/prisma.service';
import type { AuthContext } from '../../common/auth/auth-context';
import { BusinessRuleError, NotFound } from '../../common/http/errors';

/**
 * Location ids the request may see stock for: the requested location (if
 * accessible), the requested branch's locations, or every location in the
 * user's branches. Returns null for "all locations in the business".
 */
export async function locationScope(db: PrismaService | Tx, ctx: AuthContext, q: { branchId?: string; locationId?: string }): Promise<string[] | null> {
  if (q.locationId) {
    const loc = await db.location.findFirst({ where: { id: q.locationId, businessId: ctx.businessId }, select: { id: true, branchId: true } });
    if (!loc) throw new NotFound('Location');
    ctx.assertBranch(loc.branchId);
    return [loc.id];
  }
  const branches = ctx.branchScope(q.branchId);
  if (branches === null) return null;
  const locs = await db.location.findMany({ where: { businessId: ctx.businessId, branchId: { in: branches } }, select: { id: true } });
  return locs.map((l) => l.id);
}

/** Loads an active location the user may post stock to. */
export async function usableLocation(db: PrismaService | Tx, ctx: AuthContext, locationId: string) {
  const loc = await db.location.findFirst({ where: { id: locationId, businessId: ctx.businessId }, include: { branch: { select: { id: true, name: true, isActive: true } } } });
  if (!loc) throw new NotFound('Location');
  ctx.assertBranch(loc.branchId);
  if (!loc.isActive || !loc.branch.isActive) {
    throw new BusinessRuleError('LOCATION_INACTIVE', `${loc.name} is inactive. Reactivate it before recording stock there.`, HttpStatus.UNPROCESSABLE_ENTITY, { fieldErrors: { locationId: 'This location is inactive.' } });
  }
  return loc;
}
