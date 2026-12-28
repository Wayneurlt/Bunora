import type { AccountSubtype, AccountType, ApprovalType } from '../../generated/prisma/client';

export interface AccountTemplate {
  code: string;
  name: string;
  type: AccountType;
  subtype: AccountSubtype;
  /** Accounts that automatic postings depend on. */
  systemKey?: string;
  description?: string;
}

/**
 * Default chart of accounts for a Kenyan retail/wholesale business.
 * Businesses can add accounts; system accounts cannot be deleted.
 */
export const CHART_OF_ACCOUNTS: AccountTemplate[] = [
  // Assets
  { code: '1010', name: 'Cash on Hand', type: 'ASSET', subtype: 'CASH', systemKey: 'cash' },
  { code: '1015', name: 'Till Cash', type: 'ASSET', subtype: 'CASH', systemKey: 'till_cash', description: 'Cash held in POS tills during cashier shifts.' },
  { code: '1020', name: 'Petty Cash', type: 'ASSET', subtype: 'CASH', systemKey: 'petty_cash' },
  { code: '1030', name: 'M-Pesa', type: 'ASSET', subtype: 'MOBILE_MONEY', systemKey: 'mpesa', description: 'M-Pesa till / paybill balance (recorded manually).' },
  { code: '1040', name: 'Bank Account', type: 'ASSET', subtype: 'BANK', systemKey: 'bank' },
  { code: '1050', name: 'Card Settlements Receivable', type: 'ASSET', subtype: 'OTHER_CURRENT_ASSET', systemKey: 'card_clearing', description: 'Card payments awaiting settlement to the bank.' },
  { code: '1100', name: 'Accounts Receivable', type: 'ASSET', subtype: 'RECEIVABLE', systemKey: 'accounts_receivable' },
  { code: '1110', name: 'Provision for Doubtful Debts', type: 'ASSET', subtype: 'RECEIVABLE', systemKey: 'bad_debt_provision', description: 'Contra-asset: credit balance.' },
  { code: '1200', name: 'Inventory', type: 'ASSET', subtype: 'INVENTORY', systemKey: 'inventory' },
  { code: '1210', name: 'Goods in Transit', type: 'ASSET', subtype: 'INVENTORY', systemKey: 'inventory_in_transit', description: 'Stock dispatched between branches but not yet received.' },
  { code: '1300', name: 'VAT Input (Recoverable)', type: 'ASSET', subtype: 'OTHER_CURRENT_ASSET', systemKey: 'vat_input' },
  { code: '1310', name: 'Prepayments', type: 'ASSET', subtype: 'OTHER_CURRENT_ASSET' },
  { code: '1500', name: 'Furniture, Fittings & Equipment', type: 'ASSET', subtype: 'FIXED_ASSET' },
  { code: '1510', name: 'Motor Vehicles', type: 'ASSET', subtype: 'FIXED_ASSET' },
  // Liabilities
  { code: '2000', name: 'Accounts Payable', type: 'LIABILITY', subtype: 'PAYABLE', systemKey: 'accounts_payable' },
  { code: '2010', name: 'Goods Received Not Invoiced', type: 'LIABILITY', subtype: 'OTHER_CURRENT_LIABILITY', systemKey: 'grni' },
  { code: '2100', name: 'VAT Output Payable', type: 'LIABILITY', subtype: 'TAX_LIABILITY', systemKey: 'vat_output' },
  { code: '2200', name: 'Customer Deposits & Credit Balances', type: 'LIABILITY', subtype: 'OTHER_CURRENT_LIABILITY', systemKey: 'customer_credit' },
  { code: '2300', name: 'Accrued Expenses', type: 'LIABILITY', subtype: 'OTHER_CURRENT_LIABILITY' },
  { code: '2500', name: 'Loans Payable', type: 'LIABILITY', subtype: 'LONG_TERM_LIABILITY' },
  // Equity
  { code: '3000', name: "Owner's Capital", type: 'EQUITY', subtype: 'EQUITY', systemKey: 'owner_capital' },
  { code: '3100', name: 'Opening Balance Equity', type: 'EQUITY', subtype: 'EQUITY', systemKey: 'opening_equity' },
  { code: '3200', name: 'Retained Earnings', type: 'EQUITY', subtype: 'RETAINED_EARNINGS', systemKey: 'retained_earnings' },
  { code: '3300', name: "Owner's Drawings", type: 'EQUITY', subtype: 'EQUITY', systemKey: 'drawings' },
  // Revenue
  { code: '4000', name: 'Sales Revenue', type: 'REVENUE', subtype: 'SALES', systemKey: 'sales_revenue' },
  { code: '4010', name: 'Sales Returns', type: 'REVENUE', subtype: 'SALES', systemKey: 'sales_returns', description: 'Contra-revenue: debit balance.' },
  { code: '4020', name: 'Sales Discounts', type: 'REVENUE', subtype: 'SALES', systemKey: 'sales_discounts', description: 'Contra-revenue: debit balance.' },
  { code: '4100', name: 'Other Income', type: 'REVENUE', subtype: 'OTHER_INCOME', systemKey: 'other_income' },
  { code: '4110', name: 'Inventory Gains', type: 'REVENUE', subtype: 'OTHER_INCOME', systemKey: 'inventory_gain', description: 'Stock count surpluses.' },
  // Cost of sales
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE', subtype: 'COST_OF_SALES', systemKey: 'cogs' },
  { code: '5100', name: 'Inventory Losses & Shrinkage', type: 'EXPENSE', subtype: 'COST_OF_SALES', systemKey: 'inventory_loss' },
  { code: '5110', name: 'Damaged & Expired Stock', type: 'EXPENSE', subtype: 'COST_OF_SALES', systemKey: 'inventory_damage' },
  // Operating expenses
  { code: '6010', name: 'Rent', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6020', name: 'Salaries & Wages', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6030', name: 'Electricity', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6040', name: 'Water', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6050', name: 'Internet & Telephone', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6060', name: 'Transport', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6070', name: 'Fuel', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6080', name: 'Repairs & Maintenance', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6090', name: 'Marketing & Advertising', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6100', name: 'Other Utilities', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6110', name: 'Bank Charges & M-Pesa Fees', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', systemKey: 'bank_charges' },
  { code: '6120', name: 'Bad Debts', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', systemKey: 'bad_debts' },
  { code: '6130', name: 'Licences & Permits', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6900', name: 'Miscellaneous Expenses', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE' },
  { code: '6990', name: 'Cash Over / Short', type: 'EXPENSE', subtype: 'OTHER_EXPENSE', systemKey: 'cash_over_short' },
];

/** Default expense categories → GL account code. */
export const EXPENSE_CATEGORIES: [string, string][] = [
  ['Rent', '6010'], ['Salaries', '6020'], ['Electricity', '6030'], ['Water', '6040'], ['Internet', '6050'],
  ['Transport', '6060'], ['Fuel', '6070'], ['Repairs', '6080'], ['Marketing', '6090'], ['Utilities', '6100'],
  ['Bank & M-Pesa charges', '6110'], ['Licences & permits', '6130'], ['Miscellaneous', '6900'],
];

/** Default approval rules. Threshold null = always requires approval. */
export const APPROVAL_RULES: { type: ApprovalType; enabled: boolean; thresholdAmount?: string }[] = [
  { type: 'DISCOUNT_OVERRIDE', enabled: true },
  { type: 'SALE_REFUND', enabled: true },
  { type: 'SALE_VOID', enabled: true },
  { type: 'PURCHASE_ORDER', enabled: true, thresholdAmount: '50000' },
  { type: 'SUPPLIER_PAYMENT', enabled: true, thresholdAmount: '100000' },
  { type: 'STOCK_ADJUSTMENT', enabled: true },
  { type: 'STOCK_TRANSFER', enabled: false },
  { type: 'MANUAL_JOURNAL', enabled: true },
  { type: 'EXPENSE', enabled: true, thresholdAmount: '20000' },
];

export const DEFAULT_UNITS: { name: string; abbreviation: string; allowsDecimal: boolean }[] = [
  { name: 'Piece', abbreviation: 'pc', allowsDecimal: false },
  { name: 'Bottle', abbreviation: 'btl', allowsDecimal: false },
  { name: 'Packet', abbreviation: 'pkt', allowsDecimal: false },
  { name: 'Carton', abbreviation: 'ctn', allowsDecimal: false },
  { name: 'Crate', abbreviation: 'crt', allowsDecimal: false },
  { name: 'Bale', abbreviation: 'bale', allowsDecimal: false },
  { name: 'Bag', abbreviation: 'bag', allowsDecimal: false },
  { name: 'Dozen', abbreviation: 'dz', allowsDecimal: false },
  { name: 'Kilogram', abbreviation: 'kg', allowsDecimal: true },
  { name: 'Gram', abbreviation: 'g', allowsDecimal: true },
  { name: 'Litre', abbreviation: 'L', allowsDecimal: true },
  { name: 'Metre', abbreviation: 'm', allowsDecimal: true },
];
