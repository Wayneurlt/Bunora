export interface Page<T> { items: T[]; total: number; page: number; pageSize: number; pageCount: number }

export interface Unit { id: string; name: string; abbreviation: string; allowsDecimal: boolean; isActive: boolean; productCount?: number }
export interface Category { id: string; name: string; parentId: string | null; isActive: boolean; productCount?: number }
export interface Brand { id: string; name: string; isActive: boolean; productCount?: number }
export interface TaxRate { id: string; name: string; code: string; rate: string; kind: string; isDefault: boolean; isActive: boolean }
export interface StockLocation { id: string; name: string; code: string; type: string; isDefault: boolean; branch: { id: string; name: string; isHeadOffice: boolean } }

export type StockStatus = 'ok' | 'low' | 'out' | 'untracked';

export interface ProductRow {
  id: string; name: string; sku: string; barcode: string | null; status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  retailPrice: string; wholesalePrice: string | null; costPrice?: string; reorderLevel: string; trackInventory: boolean;
  category: { id: string; name: string } | null; brand: { id: string; name: string } | null; baseUnit: { id: string; abbreviation: string };
  onHand: string; stockValue?: string; stockStatus: StockStatus;
  taxRate?: { rate: string; isActive?: boolean } | null;
}

export interface ProductUnitRow {
  id: string; unitId: string; conversionFactor: string; barcode: string | null; retailPrice: string | null; wholesalePrice: string | null;
  distributorPrice: string | null; isDefaultSale: boolean; isDefaultPurchase: boolean; unit: { id: string; name: string; abbreviation: string };
}

export interface ProductDetail extends Omit<ProductRow, 'onHand' | 'stockValue' | 'stockStatus' | 'baseUnit'> {
  description: string | null; distributorPrice: string | null; minimumPrice: string | null; reorderQuantity: string; trackBatches: boolean;
  taxRate: { id: string; name: string; code: string; rate: string } | null;
  baseUnit: { id: string; name: string; abbreviation: string; allowsDecimal: boolean };
  units: ProductUnitRow[];
  stock: { location: { id: string; name: string; code: string; type: string; branch: { id: string; name: string } }; quantity: string; averageCost?: string; totalValue?: string }[];
  movements: MovementRow[];
  priceHistory: { id: string; priceType: string; oldPrice: string | null; newPrice: string; reason: string | null; createdAt: string }[];
  createdAt: string; updatedAt: string;
}

export interface MovementRow {
  id: string; type: string; quantity: string; unitCost?: string; totalCost?: string; balanceAfter: string; occurredAt: string;
  referenceType: string; referenceId: string; note: string | null; batchNumber: string | null;
  product?: { id: string; name: string; sku: string; baseUnit: { abbreviation: string } };
  location: { id?: string; name: string }; createdBy?: string | null;
}

export interface AdjustmentRow {
  id: string; number: string; reason: string; status: string; notes: string | null; createdAt: string; postedAt: string | null;
  location: { name: string; branch: { name: string } }; itemCount: number; requestedBy: string | null; approvedBy: string | null;
}

export interface AdjustmentDetail extends Omit<AdjustmentRow, 'itemCount' | 'location'> {
  requestedById: string;
  location: { id: string; name: string; code: string; branch: { id: string; name: string } };
  items: { id: string; productId: string; quantityChange: string; unitCost?: string; value?: string; batchNumber: string | null; expiryDate: string | null; note: string | null; product: { id: string; name: string; sku: string; baseUnit: { abbreviation: string } } }[];
  approval: { status: string; comment: string | null; decidedAt: string | null } | null;
  journal: { id: string; number: string; totalDebit: string } | null;
}

export const MOVEMENT_LABELS: Record<string, string> = {
  OPENING: 'Opening stock', PURCHASE_RECEIPT: 'Goods received', PURCHASE_RETURN: 'Returned to supplier', SALE: 'Sale', SALE_RETURN: 'Customer return',
  DELIVERY: 'Delivery', TRANSFER_OUT: 'Transfer out', TRANSFER_IN: 'Transfer in', ADJUSTMENT_IN: 'Correction (in)', ADJUSTMENT_OUT: 'Correction (out)',
  DAMAGE: 'Damaged', EXPIRY: 'Expired', LOSS: 'Lost / stolen', COUNT_VARIANCE: 'Count variance',
};
export const REASON_LABELS: Record<string, string> = { DAMAGE: 'Damaged stock', EXPIRY: 'Expired stock', LOSS: 'Lost / stolen', CORRECTION: 'Correction', STOCK_COUNT: 'Stock count', OPENING: 'Opening stock' };
export const ADJ_STATUS: Record<string, { label: string; color: 'success' | 'warning' | 'error' | 'neutral' | 'info' }> = {
  POSTED: { label: 'Posted', color: 'success' }, PENDING_APPROVAL: { label: 'Awaiting approval', color: 'warning' }, REJECTED: { label: 'Rejected', color: 'error' },
  DRAFT: { label: 'Draft', color: 'neutral' }, CANCELLED: { label: 'Cancelled', color: 'neutral' },
};
export const STOCK_STATUS: Record<StockStatus, { label: string; color: 'success' | 'warning' | 'error' | 'neutral' }> = {
  ok: { label: 'In stock', color: 'success' }, low: { label: 'Low stock', color: 'warning' }, out: { label: 'Out of stock', color: 'error' }, untracked: { label: 'Not tracked', color: 'neutral' },
};

/* Receiving stock from suppliers */

export interface SupplierOption { id: string; code: string; name: string; phone: string | null; contactPerson: string | null; balance: string }

export interface ReceiveContext {
  today: string;
  vatRegistered: boolean;
  defaultVatRate: string;
  payAccounts: { id: string; name: string; type: 'CASH' | 'TILL' | 'PETTY_CASH' | 'BANK' | 'MOBILE_MONEY'; branchId: string | null }[];
  can: { pay: boolean; createSuppliers: boolean; viewCosts: boolean };
}

export interface GoodsReceiptRow {
  id: string; number: string; receivedAt: string; supplierRef: string | null; itemCount: number; total: string; paid: boolean; receivedBy: string | null;
  supplier: { id: string; name: string };
  location: { id: string; name: string; branch: { id: string; name: string } };
}

export interface GoodsReceiptDetail {
  id: string; number: string; status: string; receivedAt: string; date: string; supplierRef: string | null; notes: string | null; receivedBy: string | null;
  supplier: { id: string; code: string; name: string; phone: string | null };
  location: { id: string; name: string; code: string; branch: { id: string; name: string } };
  items: { id: string; product: { id: string; name: string; sku: string; baseUnit: { abbreviation: string } }; quantity: string; unitCost: string; lineTotal: string; batchNumber: string | null; expiryDate: string | null }[];
  net: string; vat: string; total: string; supplierBalance: string;
  payment: { number: string; amount: string; method: string; reference: string | null; paidAt: string; account: { id: string; name: string; type: string } | null } | null;
  journals: { id: string; number: string; source: string; date: string; description: string }[];
}

export const MONEY_ACCOUNT_TYPE_LABELS: Record<string, string> = {
  TILL: 'Till cash', CASH: 'Cash', PETTY_CASH: 'Petty cash', MOBILE_MONEY: 'M-Pesa', BANK: 'Bank',
};
