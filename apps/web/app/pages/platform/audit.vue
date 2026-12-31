<script setup lang="ts">
import type { PlatformAuditRow } from '~/types/platform';
import type { Page } from '~/types/inventory';

definePageMeta({ platformAdmin: true });
useHead({ title: 'Audit log · Platform · Bunora' });

const api = useApi();
const kind = ref<'all' | 'business' | 'team' | 'billing' | 'security'>('all');
const search = ref('');
const debounced = refDebounced(search, 300);
const page = ref(1);
watch([kind, debounced], () => { page.value = 1; });
const { data: list, status } = useAsyncData(
  'platform-audit',
  () => api<Page<PlatformAuditRow>>('/platform/audit', { query: { kind: kind.value, search: debounced.value || undefined, page: page.value, pageSize: 30 } }),
  { watch: [kind, debounced, page] },
);
const kinds = [
  { label: 'Everything', value: 'all' },
  { label: 'Businesses', value: 'business' },
  { label: 'Plans & payments', value: 'billing' },
  { label: 'Team', value: 'team' },
  { label: 'Security', value: 'security' },
];
const ICONS: Record<string, string> = {
  'business.registered': 'i-lucide-sparkles',
  'platform.business_suspended': 'i-lucide-ban',
  'platform.business_reactivated': 'i-lucide-rotate-ccw',
  'platform.payment_recorded': 'i-lucide-banknote',
  'platform.payment_voided': 'i-lucide-undo-2',
  'platform.password_reset': 'i-lucide-key-round',
  'platform.admin_password_reset': 'i-lucide-key-round',
  'platform.account_unlocked': 'i-lucide-lock-open',
};
const iconFor = (a: string) => ICONS[a] ?? (a.startsWith('platform.admin_') ? 'i-lucide-shield-check' : a.startsWith('platform.plan') || a.startsWith('platform.subscription') ? 'i-lucide-layers' : 'i-lucide-dot');
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Audit log" description="Business sign-ups and everything platform administrators did. Entries cannot be edited or deleted." />
    </template>
    <template #body>
      <UCard :ui="{ body: 'p-0 sm:p-0', header: 'flex flex-wrap items-center gap-3 justify-between' }">
        <template #header>
          <UTabs v-model="kind" :items="kinds" :content="false" size="sm" color="neutral" class="max-w-full overflow-x-auto" />
          <UInput v-model="search" icon="i-lucide-search" placeholder="Search summaries or businesses" class="w-full sm:w-72" aria-label="Search the audit log" />
        </template>
        <div v-if="status === 'pending' && !list" class="p-4 space-y-3"><USkeleton v-for="i in 8" :key="i" class="h-10" /></div>
        <UEmpty v-else-if="!list?.items.length" icon="i-lucide-scroll-text" title="Nothing found" class="py-12" />
        <ul v-else class="divide-y divide-default">
          <li v-for="a in list.items" :key="a.id" class="flex items-start gap-3 px-4 py-3">
            <span class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-elevated text-muted"><UIcon :name="iconFor(a.action)" class="size-4" /></span>
            <div class="flex-1 min-w-0">
              <p class="text-sm text-highlighted">{{ a.summary }}</p>
              <p class="text-xs text-muted">
                <NuxtLink v-if="a.business" :to="`/platform/businesses/${a.business.id}`" class="hover:underline">{{ a.business.name }}</NuxtLink><template v-if="a.business"> · </template>
                {{ a.by ? a.by.fullName : 'System' }}<template v-if="a.by && !a.by.isPlatformAdmin"> (business)</template>
                <template v-if="a.ip"> · {{ a.ip }}</template>
              </p>
            </div>
            <time class="shrink-0 text-xs text-muted whitespace-nowrap" :datetime="a.createdAt" :title="formatDateTime(a.createdAt)">{{ timeAgo(a.createdAt) }}</time>
          </li>
        </ul>
        <template v-if="list && list.pageCount > 1" #footer>
          <div class="flex justify-end"><UPagination v-model:page="page" :total="list.total" :items-per-page="list.pageSize" /></div>
        </template>
      </UCard>
    </template>
  </AppPage>
</template>
