import type { PermissionGroup } from '@bunora/shared';

export interface RoleRow {
  id: string; key: string | null; name: string; description: string | null; isLocked: boolean; permissions: string[]; userCount: number;
}

export function useRoles() {
  return useAsyncData('roles', () => useApi()<RoleRow[]>('/roles'), { default: () => [] as RoleRow[] });
}

export function usePermissionCatalogue() {
  return useAsyncData('permission-catalogue', () => useApi()<PermissionGroup[]>('/roles/permissions'), { default: () => [] as PermissionGroup[] });
}
