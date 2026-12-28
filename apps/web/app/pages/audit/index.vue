<script setup lang="ts">
definePageMeta({ permissions: ['audit.view'] });
useHead({ title: 'Audit trail · Bunora' });

interface Page<T> { items: T[]; total: number; page: number; pageSize: number; pageCount: number }
interface AuditRow { id: string; action: string; entityType: string; entityId: string | null; summary: string; userName: string; ip: string | null; createdAt: string; before: unknown; after: unknown; branchId: string | null }
interface LoginRow { id: string; email: string; success: boolean; reason: string | null; ip: string | null; userAgent: string | null; createdAt: string; user: { fullName: string } | null }

const tab = ref<'activity' | 'logins'>('activity');
const tabs = [
  { label: 'Activity', value: 'activity', icon: 'i-lucide-scroll-text' },
  { label: 'Sign-ins', value: 'logins', icon: 'i-lucide-log-in' },
];
const search = ref('');
const debounced = refDebounced(search, 300);
const from = ref(shiftYmd(todayYmd(), -29));
const to = ref(todayYmd());
const entityType = ref<string>('all');
const outcome = ref<'all' | 'true' | 'false'>('all');
const page = ref(1);
watch([debounced, from, to, entityType, outcome, tab], () => { page.value = 1; });

const entityItems = [
  { label: 'All records', value: 'all' }, { label: 'Business', value: 'Business' }, { label: 'Settings', value: 'BusinessSettings' },
  { label: 'Branches', value: 'Branch' }, { label: 'Locations', value: 'StockLocation' }, { label: 'Employees', value: 'User' }, { label: 'Roles', value: 'Role' },
  { label: 'Numbering', value: 'DocumentSequence' },
];
const outcomeItems = [{ label: 'All sign-ins', value: 'all' }, { label: 'Successful', value: 'true' }, { label: 'Failed', value: 'false' }];

const validRange = computed(() => !!from.value && !!to.value && from.value <= to.value);
const api = useApi();
const { data: activity, status: activityStatus } = useAsyncData('audit-activity', () => {
  if (tab.value !== 'activity' || !validRange.value) return Promise.resolve(null);
  return api<Page<AuditRow>>('/audit', { query: { page: page.value, pageSize: 25, search: debounced.value || undefined, from: from.value, to: to.value, entityType: entityType.value === 'all' ? undefined : entityType.value } });
}, { watch: [tab, page, debounced, from, to, entityType] });
const { data: logins, status: loginStatus } = useAsyncData('audit-logins', () => {
  if (tab.value !== 'logins' || !validRange.value) return Promise.resolve(null);
  return api<Page<LoginRow> & { summary: { failedLast24h: number; lockedAccounts: number } }>('/audit/logins', { query: { page: page.value, pageSize: 25, search: debounced.value || undefined, from: from.value, to: to.value, success: outcome.value === 'all' ? undefined : outcome.value } });
}, { watch: [tab, page, debounced, from, to, outcome] });

const expanded = ref<string | null>(null);
const actionIcon = (a: string) => a.startsWith('auth.') ? 'i-lucide-key-round' : a.includes('created') || a.includes('registered') ? 'i-lucide-plus-circle' : a.includes('suspend') || a.includes('deleted') ? 'i-lucide-ban' : 'i-lucide-pencil';
const reasonLabels: Record<string, string> = { BAD_PASSWORD: 'Wrong password', BAD_PASSWORD_LOCKED: 'Wrong password — account locked', LOCKED: 'Account locked', SUSPENDED: 'Account suspended', BUSINESS_SUSPENDED: 'Business suspended', UNKNOWN_EMAIL: 'Unknown email' };

/** Field-level differences between the before/after snapshots. */
function diff(before: unknown, after: unknown) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const skip = new Set(['updatedAt', 'createdAt', 'id', 'businessId']);
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    .filter((k) => !skip.has(k) && JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    .map((k) => ({ field: k, before: fmt(b[k]), after: fmt(a[k]) }));
}
const fmt = (v: unknown) => v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Audit trail">
      </PageHeader>
      <PageToolbar>
        <template #left>
          <UTabs v-model="tab" :items="tabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" />
        </template>
      </PageToolbar>
    </template>
    <template #body>
      <div class="flex flex-wrap items-end gap-3">
        <UInput v-model="search" icon="i-lucide-search" :placeholder="tab === 'activity' ? 'Search descriptions…' : 'Search by email…'" class="w-full sm:w-64" aria-label="Search" />
        <UFormField label="From" size="sm"><UInput v-model="from" type="date" :max="to" /></UFormField>
        <UFormField label="To" size="sm"><UInput v-model="to" type="date" :min="from" :max="todayYmd()" /></UFormField>
        <USelect v-if="tab === 'activity'" v-model="entityType" :items="entityItems" value-key="value" class="w-44" aria-label="Record type" />
        <USelect v-else v-model="outcome" :items="outcomeItems" value-key="value" class="w-40" aria-label="Outcome" />
      </div>
      <p v-if="!validRange" class="text-sm text-error" role="alert">The start date must be on or before the end date.</p>

      <template v-if="tab === 'activity'">
        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <div v-if="activityStatus === 'pending' && !activity" class="p-4 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-10" /></div>
          <UEmpty v-else-if="!activity?.items.length" icon="i-lucide-scroll-text" title="No activity in this period" description="Changes made by employees appear here as they happen." class="py-12" />
          <ul v-else class="divide-y divide-default">
            <li v-for="row in activity.items" :key="row.id">
              <button type="button" class="w-full flex items-start gap-3 px-6 py-3.5 text-left hover:bg-elevated/50 focus-visible:outline-2 focus-visible:outline-primary" :aria-expanded="expanded === row.id" @click="expanded = expanded === row.id ? null : row.id">
                <UIcon :name="actionIcon(row.action)" class="size-4 mt-0.5 text-muted shrink-0" />
                <div class="flex-1 min-w-0">
                  <p class="text-sm text-highlighted">{{ row.summary }}</p>
                  <p class="text-xs text-muted">{{ row.userName }} · {{ row.entityType }} · <span class="font-mono">{{ row.action }}</span><template v-if="row.ip"> · {{ row.ip }}</template></p>
                </div>
                <span class="text-xs text-muted shrink-0 tabular" :title="formatDateTime(row.createdAt)">{{ formatDateTime(row.createdAt) }}</span>
              </button>
              <div v-if="expanded === row.id" class="px-4 pb-4 pl-11">
                <table v-if="diff(row.before, row.after).length" class="w-full text-xs">
                  <thead class="text-left text-muted"><tr><th class="py-1 pr-3 font-medium">Field</th><th class="py-1 pr-3 font-medium">Before</th><th class="py-1 font-medium">After</th></tr></thead>
                  <tbody>
                    <tr v-for="d in diff(row.before, row.after)" :key="d.field" class="align-top">
                      <td class="py-1 pr-3 font-mono">{{ d.field }}</td>
                      <td class="py-1 pr-3 text-error break-all">{{ d.before }}</td>
                      <td class="py-1 text-success break-all">{{ d.after }}</td>
                    </tr>
                  </tbody>
                </table>
                <p v-else class="text-xs text-muted">No field-level changes were recorded for this action.</p>
              </div>
            </li>
          </ul>
        </UCard>
        <div v-if="activity && activity.pageCount > 1" class="flex justify-between items-center">
          <span class="text-sm text-muted">{{ formatNumber(activity.total) }} entries</span>
          <UPagination v-model:page="page" :total="activity.total" :items-per-page="activity.pageSize" />
        </div>
      </template>

      <template v-else>
        <div v-if="logins" class="grid gap-4 sm:grid-cols-2">
          <StatTile label="Failed sign-ins (24 h)" :value="formatNumber(logins.summary.failedLast24h)" icon="i-lucide-shield-alert" />
          <StatTile label="Locked accounts" :value="formatNumber(logins.summary.lockedAccounts)" icon="i-lucide-lock" />
        </div>
        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <div v-if="loginStatus === 'pending' && !logins" class="p-4 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-10" /></div>
          <UEmpty v-else-if="!logins?.items.length" icon="i-lucide-log-in" title="No sign-ins in this period" class="py-12" />
          <ul v-else class="divide-y divide-default">
            <li v-for="l in logins.items" :key="l.id" class="flex items-center gap-3 px-6 py-3.5 text-sm">
              <UIcon :name="l.success ? 'i-lucide-log-in' : 'i-lucide-shield-alert'" :class="l.success ? 'text-success' : 'text-error'" class="size-4 shrink-0" />
              <div class="flex-1 min-w-0">
                <p class="text-highlighted">{{ l.user?.fullName ?? l.email }} <span class="text-muted">— {{ l.success ? 'signed in' : reasonLabels[l.reason ?? ''] ?? 'failed sign-in' }}</span></p>
                <p class="text-xs text-muted truncate">{{ l.email }} · {{ describeUserAgent(l.userAgent) }} · {{ l.ip ?? 'unknown IP' }}</p>
              </div>
              <span class="text-xs text-muted shrink-0 tabular">{{ formatDateTime(l.createdAt) }}</span>
            </li>
          </ul>
        </UCard>
        <div v-if="logins && logins.pageCount > 1" class="flex justify-between items-center">
          <span class="text-sm text-muted">{{ formatNumber(logins.total) }} sign-ins</span>
          <UPagination v-model:page="page" :total="logins.total" :items-per-page="logins.pageSize" />
        </div>
      </template>
    </template>
  </AppPage>
</template>
