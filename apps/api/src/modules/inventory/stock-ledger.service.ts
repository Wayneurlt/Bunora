import { HttpStatus, Injectable } from '@nestjs/common';
import type { StockMovementType } from '../../generated/prisma/client';
import type { Tx } from '../../prisma/prisma.service';
import { BusinessRuleError } from '../../common/http/errors';
import { dec, Decimal, money, qty, unitCost, ZERO, type DecimalInput } from '../../common/util/money';

export interface MovementContext {
  businessId: string;
  branchId: string;
  locationId: string;
  productId: string;
  type: StockMovementType;
  referenceType: string;
  referenceId: string;
  occurredAt?: Date;
  createdById?: string | null;
  note?: string | null;
  batchNumber?: string | null;
  expiryDate?: Date | null;
}

export interface MovementResult {
  /** Value moved, always positive, 2 dp. */
  totalCost: Decimal;
  /** Cost per base unit, 4 dp. */
  unitCost: Decimal;
  balanceAfter: Decimal;
  movementId: string;
}

/**
 * The perpetual inventory engine. Every change to stock goes through
 * `receive` or `issue`, which (inside the caller's transaction):
 *   1. lock the product's balance row at the location (serialising concurrent sales, receipts, etc.),
 *   2. cost the movement by the business's method (weighted average or FIFO),
 *   3. update the balance and FIFO/batch cost layers,
 *   4. append an immutable StockMovement.
 * The caller posts the matching journal using the returned cost.
 */
@Injectable()
export class StockLedgerService {
  private async settings(tx: Tx, businessId: string) {
    const s = await tx.businessSettings.findUniqueOrThrow({ where: { businessId }, select: { inventoryCostingMethod: true, allowNegativeStock: true } });
    return s;
  }

  /**
   * Ensures the balance row exists and locks it, in one round trip: the
   * no-op ON CONFLICT update takes the same row lock as SELECT … FOR UPDATE.
   */
  private async lockBalance(tx: Tx, m: MovementContext) {
    const rows = await tx.$queryRaw<{ id: string; quantity: unknown; averageCost: unknown; totalValue: unknown }[]>`
      INSERT INTO inventory_balances (id, "businessId", "productId", "locationId", quantity, "averageCost", "totalValue", "updatedAt")
      VALUES (gen_random_uuid(), ${m.businessId}::uuid, ${m.productId}::uuid, ${m.locationId}::uuid, 0, 0, 0, now())
      ON CONFLICT ("productId", "locationId") DO UPDATE SET "updatedAt" = inventory_balances."updatedAt"
      RETURNING id, quantity, "averageCost", "totalValue"`;
    const r = rows[0]!;
    return { id: r.id, quantity: dec(String(r.quantity)), averageCost: dec(String(r.averageCost)), totalValue: dec(String(r.totalValue)) };
  }

  /** Adds stock at `cost` per base unit. */
  async receive(tx: Tx, m: MovementContext & { quantity: DecimalInput; unitCost: DecimalInput }): Promise<MovementResult> {
    const q = qty(m.quantity);
    const cost = unitCost(m.unitCost);
    if (q.lte(0)) throw new Error('receive() needs a positive quantity');
    if (cost.isNegative()) throw new Error('Unit cost cannot be negative');
    const bal = await this.lockBalance(tx, m);

    const value = money(q.times(cost));
    const newQty = qty(bal.quantity.plus(q));
    const newValue = money(bal.totalValue.plus(value));
    const newAvg = newQty.gt(0) ? unitCost(newValue.div(newQty)) : cost;
    await tx.inventoryBalance.update({ where: { id: bal.id }, data: { quantity: newQty, totalValue: newValue, averageCost: newAvg } });

    const movement = await this.record(tx, m, q, cost, value, newQty);
    // A receipt that refills negative stock only leaves the positive remainder in a layer.
    const layerQty = Decimal.min(q, Decimal.max(newQty, ZERO));
    if (layerQty.gt(0)) {
      await tx.inventoryLayer.create({
        data: {
          businessId: m.businessId, productId: m.productId, locationId: m.locationId,
          batchNumber: m.batchNumber ?? null, expiryDate: m.expiryDate ?? null, receivedAt: m.occurredAt ?? new Date(),
          originalQuantity: q, remainingQuantity: layerQty, unitCost: cost, sourceMovementId: movement.id,
        },
      });
    }
    return { totalCost: value, unitCost: cost, balanceAfter: newQty, movementId: movement.id };
  }

  /** Removes stock, costing it by the business's method. Refuses to go below zero unless the business allows it. */
  async issue(tx: Tx, m: MovementContext & { quantity: DecimalInput; productName?: string }): Promise<MovementResult> {
    const q = qty(m.quantity);
    if (q.lte(0)) throw new Error('issue() needs a positive quantity');
    const { inventoryCostingMethod, allowNegativeStock } = await this.settings(tx, m.businessId);
    const bal = await this.lockBalance(tx, m);
    const newQty = qty(bal.quantity.minus(q));
    if (newQty.isNegative() && !allowNegativeStock) {
      const name = m.productName ?? (await tx.product.findUnique({ where: { id: m.productId }, select: { name: true } }))?.name ?? 'this product';
      throw new BusinessRuleError(
        'INSUFFICIENT_STOCK',
        `Not enough stock of ${name}: ${bal.quantity.toFixed()} available, ${q.toFixed()} needed.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        { productId: m.productId, available: bal.quantity.toFixed(4), requested: q.toFixed(4) },
      );
    }

    // Consume cost layers oldest-first (a named batch first). FIFO takes its cost from them.
    const layers = await tx.inventoryLayer.findMany({
      where: { productId: m.productId, locationId: m.locationId, remainingQuantity: { gt: 0 } },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    if (m.batchNumber) layers.sort((a, b) => Number(b.batchNumber === m.batchNumber) - Number(a.batchNumber === m.batchNumber));
    let remaining = q;
    let fifoCost = ZERO;
    for (const layer of layers) {
      if (remaining.lte(0)) break;
      const take = Decimal.min(remaining, layer.remainingQuantity);
      await tx.inventoryLayer.update({ where: { id: layer.id }, data: { remainingQuantity: qty(layer.remainingQuantity.minus(take)) } });
      fifoCost = fifoCost.plus(take.times(layer.unitCost));
      remaining = remaining.minus(take);
    }
    // Stock issued beyond what is on hand (only when negative stock is allowed) is costed at the last known cost.
    const fallback = bal.averageCost.gt(0) ? bal.averageCost : dec((await tx.product.findUnique({ where: { id: m.productId }, select: { costPrice: true } }))?.costPrice);

    let value: Decimal;
    if (newQty.isZero()) {
      value = bal.totalValue; // Clearing the location: take exactly what is on the books, no rounding residue.
    } else if (inventoryCostingMethod === 'FIFO') {
      value = money(fifoCost.plus(remaining.times(fallback)));
    } else {
      const onHand = Decimal.max(bal.quantity, ZERO);
      value = q.lte(onHand)
        ? money(q.times(bal.averageCost))
        : money(bal.totalValue.plus(q.minus(onHand).times(fallback)));
    }
    if (value.isNegative()) value = ZERO;
    const newValue = money(bal.totalValue.minus(value));
    const newAvg = inventoryCostingMethod === 'FIFO' && newQty.gt(0) ? unitCost(newValue.div(newQty)) : bal.averageCost.gt(0) ? bal.averageCost : unitCost(fallback);
    await tx.inventoryBalance.update({ where: { id: bal.id }, data: { quantity: newQty, totalValue: newValue, averageCost: newAvg } });

    const perUnit = unitCost(value.div(q));
    const movement = await this.record(tx, m, q.negated(), perUnit, value.negated(), newQty);
    return { totalCost: value, unitCost: perUnit, balanceAfter: newQty, movementId: movement.id };
  }

  private record(tx: Tx, m: MovementContext, signedQty: Decimal, cost: Decimal, signedValue: Decimal, balanceAfter: Decimal) {
    return tx.stockMovement.create({
      data: {
        businessId: m.businessId, branchId: m.branchId, locationId: m.locationId, productId: m.productId,
        type: m.type, quantity: signedQty, unitCost: cost, totalCost: signedValue, balanceAfter,
        referenceType: m.referenceType, referenceId: m.referenceId,
        batchNumber: m.batchNumber ?? null, expiryDate: m.expiryDate ?? null,
        note: m.note ?? null, createdById: m.createdById ?? null, occurredAt: m.occurredAt ?? new Date(),
      },
    });
  }
}
