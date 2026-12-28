import { defineStore } from 'pinia';
import type { Permission } from '@bunora/shared';

export interface Me {
  user: {
    id: string; email: string; fullName: string; phone: string | null; jobTitle: string | null;
    isPlatformAdmin: boolean; mustChangePassword: boolean; allBranches: boolean; lastLoginAt: string | null;
    roles: { id: string; name: string; key: string | null }[];
  };
  business: null | {
    id: string; name: string; businessType: string; currency: string; timezone: string; hasLogo: boolean;
    kraPin: string | null; vatRegistered: boolean; financialYearStartMonth: number;
    settings: { pricesIncludeTax: boolean; inventoryCostingMethod: string; maxDiscountPercent: string; allowCreditSales: boolean } | null;
  };
  branches: { id: string; code: string; name: string; isHeadOffice: boolean }[];
  permissions: Permission[];
}

const BRANCH_KEY = 'bunora:branch';

export const useSessionStore = defineStore('session', {
  state: () => ({
    me: null as Me | null,
    loaded: false,
    /** Branch filter shared by the dashboard and branch-aware pages. null = all accessible branches. */
    branchId: null as string | null,
    logoVersion: 0,
  }),
  getters: {
    isAuthenticated: (s) => !!s.me,
    currency: (s) => s.me?.business?.currency ?? 'KES',
    currentBranch: (s) => s.me?.branches.find((b) => b.id === s.branchId) ?? null,
  },
  actions: {
    can(permission: Permission) {
      return !!this.me?.permissions.includes(permission);
    },
    canAny(...permissions: Permission[]) {
      return permissions.some((p) => this.can(p));
    },
    async fetchMe() {
      try {
        this.me = await useApi()<Me>('/auth/me');
        const saved = import.meta.client ? localStorage.getItem(BRANCH_KEY) : null;
        this.branchId = saved && this.me.branches.some((b) => b.id === saved) ? saved : null;
        if (!this.me.user.allBranches && this.me.branches.length === 1) this.branchId = this.me.branches[0]!.id;
      } catch {
        this.me = null;
      } finally {
        this.loaded = true;
      }
      return this.me;
    },
    setBranch(id: string | null) {
      this.branchId = id;
      if (import.meta.client) id ? localStorage.setItem(BRANCH_KEY, id) : localStorage.removeItem(BRANCH_KEY);
    },
    async login(email: string, password: string) {
      await useApi()('/auth/login', { method: 'POST', body: { email, password } });
      await this.fetchMe();
    },
    async logout() {
      try {
        await useApi()('/auth/logout', { method: 'POST' });
      } finally {
        this.clear();
        await navigateTo('/login');
      }
    },
    clear() {
      this.me = null;
      this.loaded = true;
    },
  },
});
