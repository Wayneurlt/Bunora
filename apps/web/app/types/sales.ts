export type Channel = 'RETAIL' | 'WHOLESALE' | 'DISTRIBUTOR';
export type PayMethod = 'CASH' | 'MPESA' | 'CARD' | 'BANK_TRANSFER';

export interface PosUnit {
  id: string; unitId: string; name: string; abbreviation: string; allowsDecimal: boolean; conversionFactor: string; barcode: string | null;
  isDefaultSale: boolean; retailPrice: string | null; wholesalePrice: string | null; distributorPrice: string | null;
}
export interface PosProduct {
  id: string; name: string; sku: string; barcode: string | null; imagePath: string | null; categoryId: string | null; trackInventory: boolean;
  retailPrice: string; wholesalePrice: string | null; distributorPrice: string | null; minimumPrice: string | null; taxRate: string | null;
  baseUnit: { id: string; name: string; abbreviation: string; allowsDecimal: boolean };
  units: PosUnit[];
  onHand: string | null;
}

export interface CashDay {
  branch: { id: string; name: string }; date: string; salesCount: number; salesTotal: string; onAccount: string; expectedCash: string;
  takings: { method: string; amount: string }[];
  /** Cash paid to suppliers from the till that day. */
  paidOut: string;
  paidSuppliers: string;
  paidExpenses: string;
  count: { id: string; countedCash: string; variance: string; notes: string | null; countedBy: string | null; createdAt: string } | null;
}
export interface CashCountRow {
  id: string; date: string; branch: { id: string; name: string }; expectedCash: string; countedCash: string; variance: string; notes: string | null; countedBy: string | null; createdAt: string;
}

export interface PosCustomer {
  id: string; code: string; name: string; type: string; phone: string | null; email?: string | null; kraPin?: string | null;
  creditLimit?: string; paymentTermsDays?: number; onCreditHold?: boolean; outstanding?: string;
}

export interface PosContext {
  business: { name: string; vatRegistered: boolean; currency: string; defaultTaxRate: string };
  settings: { pricesIncludeTax: boolean; maxDiscountPercent: string; allowCreditSales: boolean; allowNegativeStock: boolean; receiptFooter: string | null };
  locations: { id: string; name: string; code: string; type: string; isDefault: boolean; branch: { id: string; name: string } }[];
  today: string;
  mpesaAccounts: { id: string; name: string; branchId: string | null; number: string | null }[];
  bankAccounts: { id: string; name: string; branchId: string | null; bankName: string | null }[];
  walkIn: PosCustomer | null;
  categories: { id: string; name: string }[];
  can: { wholesale: boolean; discount: boolean; discountOverride: boolean; priceOverride: boolean; credit: boolean; void: boolean; createCustomers: boolean; countCash: boolean };
}

export interface SaleRow {
  id: string; number: string; saleDate: string; status: 'COMPLETED' | 'VOIDED'; paymentStatus: string; channel: Channel; isCreditSale: boolean;
  branch: { id: string; name: string }; customer: { id: string; name: string; type: string } | null; cashier: { id: string; fullName: string } | null;
  itemCount: number; total: string; amountPaid: string; amountDue: string;
}
export interface SalesPage {
  items: SaleRow[]; total: number; page: number; pageSize: number; pageCount: number;
  summary: { count: number; total: string; outstanding: string; tax: string };
}

export interface SaleDetail {
  id: string; number: string; saleDate: string; status: 'COMPLETED' | 'VOIDED'; paymentStatus: string; channel: Channel; kind: string;
  isCreditSale: boolean; dueDate: string | null; notes: string | null; pricesIncludeTax: boolean;
  branch: { id: string; name: string; address: string | null; phone: string | null }; location: { id: string; name: string };
  customer: { id: string; code: string; name: string; type: string; phone: string | null; kraPin: string | null } | null;
  cashier: { id: string; fullName: string } | null;
  subtotal: string; discountTotal: string; taxTotal: string; total: string; netTotal: string; amountPaid: string; amountDue: string; amountRefunded: string;
  costTotal: string | null; voidedAt: string | null; voidReason: string | null; voidedBy: { id: string; fullName: string } | null;
  items: { id: string; productId: string; description: string; unitLabel: string; quantity: string; listPrice: string; unitPrice: string; discount: string; taxRate: string; tax: string; net: string; total: string; priceOverrideReason: string | null; costTotal: string | null }[];
  payments: { id: string; number: string; method: string; amount: string; reference: string | null; notes: string | null; receivedAt: string; account: { id: string; name: string } | null }[];
  journals: { id: string; number: string; source: string; date: string; amount: string }[];
  business: { name: string; legalName: string | null; kraPin: string | null; vatRegistered: boolean; address: string; city: string; phone: string; email: string; currency: string; receiptFooter: string | null };
  cashCounted: boolean;
  canVoid: boolean;
}

export const PAYMENT_STATUS: Record<string, { label: string; color: 'success' | 'warning' | 'error' | 'neutral' | 'info' }> = {
  PAID: { label: 'Paid', color: 'success' },
  PARTIAL: { label: 'Part paid', color: 'warning' },
  UNPAID: { label: 'Unpaid', color: 'error' },
  PARTIALLY_REFUNDED: { label: 'Part refunded', color: 'info' },
  REFUNDED: { label: 'Refunded', color: 'neutral' },
};

export const METHOD_ICONS: Record<string, string> = {
  CASH: 'i-lucide-banknote', MPESA: 'i-lucide-smartphone', CARD: 'i-lucide-credit-card', BANK_TRANSFER: 'i-lucide-landmark', CHEQUE: 'i-lucide-file-text', CUSTOMER_CREDIT: 'i-lucide-wallet',
};
