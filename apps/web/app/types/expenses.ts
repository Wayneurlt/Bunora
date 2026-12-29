import type { Page } from './inventory';

export interface ExpenseCategory { id: string; name: string; account: { id: string; code: string; name: string } }
export interface ExpenseContext {
  today: string;
  vatRegistered: boolean;
  branches: { id: string; name: string }[];
  categories: ExpenseCategory[];
  payAccounts: { id: string; name: string; type: string; branchId: string | null }[];
  can: { record: boolean; addCategory: boolean; cancel: boolean };
}
export interface ExpenseRow {
  id: string; number: string; date: string; description: string; reference: string | null; total: string; status: 'POSTED' | 'CANCELLED';
  category: { id: string; name: string }; branch: { id: string; name: string }; paidFrom: string | null;
}
export interface ExpensePage extends Page<ExpenseRow> {
  summary: { total: string; vat: string; count: number; topCategory: { name: string; total: string } | null };
}
export interface ExpenseDetail {
  id: string; number: string; status: 'POSTED' | 'CANCELLED'; date: string; description: string; reference: string | null;
  category: { id: string; name: string; account: { code: string; name: string } }; branch: { id: string; name: string };
  net: string; vat: string; total: string; paidFrom: { id: string; name: string; type: string } | null;
  recordedBy: string | null; createdAt: string;
  cancellation: { at: string; by: string | null; reason: string | null } | null;
  journals: { id: string; number: string; source: string; date: string; description: string }[];
}
