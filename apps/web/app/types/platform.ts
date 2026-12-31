import type { BUSINESS_TYPE_LABELS, SubscriptionPaymentMethod, SubscriptionState } from '@bunora/shared';

export interface SubscriptionView {
  planId: string | null;
  plan: { id: string; name: string; monthlyPrice: string } | null;
  trialEndsAt: string | null;
  paidUntil: string | null;
  notes: string | null;
  state: SubscriptionState;
}

export interface PlatformBusinessRow {
  id: string; name: string; businessType: keyof typeof BUSINESS_TYPE_LABELS; city: string; email: string; phone: string; kraPin: string | null;
  status: 'ACTIVE' | 'SUSPENDED'; statusReason: string | null; createdAt: string; branchCount: number; userCount: number;
  subscription: SubscriptionView;
}

export interface PlatformOverview { businesses: number; activeBusinesses: number; suspendedBusinesses: number; users: number; logins24h: number; failedLogins24h: number }

export interface PlatformBusinessDetail {
  id: string; name: string; legalName: string | null; businessType: keyof typeof BUSINESS_TYPE_LABELS; registrationNumber: string | null; kraPin: string | null;
  vatRegistered: boolean; address: string; city: string; phone: string; email: string; currency: string;
  status: 'ACTIVE' | 'SUSPENDED'; statusReason: string | null; createdAt: string;
  branches: { id: string; name: string; code: string; city: string | null; isHeadOffice: boolean; isActive: boolean }[];
  users: {
    id: string; fullName: string; email: string; phone: string | null; jobTitle: string | null; status: 'ACTIVE' | 'SUSPENDED';
    lastLoginAt: string | null; lockedUntil: string | null; mustChangePassword: boolean; createdAt: string;
    roles: { key: string | null; name: string }[]; isOwner: boolean;
  }[];
  usage: { products: number; customers: number; sales30d: number; lastSaleAt: string | null; lastSignInAt: string | null };
  history: { id: string; action: string; summary: string | null; createdAt: string; by: string | null }[];
}

export interface PlatformInsights {
  months: { month: string; newBusinesses: number; totalBusinesses: number; signIns: number; activeUsers: number }[];
  usage: { selling: number; signingInOnly: number; idle: number; suspended: number };
  byType: { key: string; label: string; count: number }[];
  byCity: { label: string; count: number }[];
}

export interface PlatformAdmin {
  id: string; fullName: string; email: string; status: 'ACTIVE' | 'SUSPENDED'; lastLoginAt: string | null; lockedUntil: string | null;
  mustChangePassword: boolean; createdAt: string; isYou: boolean;
}

export interface PlatformSecurity {
  failed24h: number; failed7d: number; successful7d: number;
  locked: { id: string; fullName: string; email: string; lockedUntil: string; failedLoginCount: number; isPlatformAdmin: boolean; business: { id: string; name: string } | null }[];
  recentFailures: { id: string; email: string; reason: string | null; ip: string | null; createdAt: string; user: { fullName: string; business: { id: string; name: string } | null } | null }[];
  topFailedEmails: { email: string; count: number }[];
}

export interface PlatformAuditRow {
  id: string; action: string; summary: string | null; ip: string | null; createdAt: string;
  business: { id: string; name: string } | null; by: { id: string; fullName: string; isPlatformAdmin: boolean } | null;
}

export interface PlatformPlan { id: string; name: string; monthlyPrice: string; description: string | null; isActive: boolean; businessCount: number }

export interface SubscriptionPayment {
  id: string; amount: string; months: number; paidAt: string; coversFrom: string; coversTo: string; method: SubscriptionPaymentMethod; reference: string | null;
  plan: { id: string; name: string } | null; createdAt: string; recordedBy: string | null;
  voidedAt: string | null; voidedBy: string | null; voidReason: string | null; canVoid: boolean;
}
export interface SubscriptionDetail extends SubscriptionView { payments: SubscriptionPayment[] }

export interface BillingRow {
  id: string; name: string; email: string; phone: string; state: SubscriptionState; plan: string | null; monthlyPrice: string | null;
  paidUntil: string | null; trialEndsAt: string | null; daysLate: number | null;
}
export interface PlatformBilling {
  today: string;
  counts: Record<SubscriptionState, number>;
  paidUpMonthlyValue: string;
  receivedThisMonth: string;
  months: { month: string; total: string; count: number }[];
  attention: BillingRow[];
  trialsEnding: BillingRow[];
  recentPayments: { id: string; amount: string; months: number; paidAt: string; method: SubscriptionPaymentMethod; reference: string | null; business: { id: string; name: string } }[];
}

export const SUBSCRIPTION_STATE_COLORS: Record<SubscriptionState, 'neutral' | 'info' | 'success' | 'warning' | 'error'> = {
  NO_PLAN: 'neutral', TRIAL: 'info', PAID: 'success', DUE_SOON: 'warning', OVERDUE: 'error',
};
