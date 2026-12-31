<script setup lang="ts">
import { BUSINESS_TYPE_LABELS, SUBSCRIPTION_STATE_LABELS } from '@bunora/shared';
import { SUBSCRIPTION_STATE_COLORS, type PlatformBusinessRow } from '~/types/platform';
import type { Page } from '~/types/inventory';

definePageMeta({ platformAdmin: true });
useHead({ title: 'Businesses · Platform · Bunora' });

const api = useApi();
const search = ref('');
const debounced = refDebounced(search, 300);
const page = ref(1);
watch(debounced, () => { page.value = 1; });
const { data: list, status, refresh } = useAsyncData(
  'platform-businesses',
  () => api<Page<PlatformBusinessRow>>('/platform/businesses', { query: { page: page.value, pageSize: 20, search: debounced.value || undefined } }),
  { watch: [page, debounced] },
);
const target = ref<PlatformBusinessRow | null>(null);
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Businesses" :description="list ? `${formatNumber(list.total)} business account${list.total === 1 ? '' : 's'} on Bunora` : undefined" />
    </template>
    <template #body>
      <UCard :ui="{ body: 'p-0 sm:p-0', header: 'flex flex-wrap items-center gap-3 justify-between' }">
        <template #header>
          <h2 class="text-sm font-semibold">All businesses</h2>
          <UInput v-model="search" icon="i-lucide-search" placeholder="Name, email or KRA PIN" class="w-full sm:w-72" aria-label="Search businesses" />
        </template>
        <div v-if="status === 'pending' && !list" class="p-4 space-y-3"><USkeleton v-for="i in 6" :key="i" class="h-14" /></div>
        <UEmpty v-else-if="!list?.items.length" icon="i-lucide-building-2" title="No businesses found" class="py-12" />
        <ul v-else class="divide-y divide-default">
          <li v-for="b in list.items" :key="b.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-elevated/50 transition-colors">
            <NuxtLink :to="`/platform/businesses/${b.id}`" class="flex-1 min-w-60 group">
              <p class="text-sm font-medium text-highlighted flex flex-wrap items-center gap-2 group-hover:text-primary">
                {{ b.name }}
                <UBadge v-if="b.status !== 'ACTIVE'" color="error" variant="subtle" size="sm" label="Suspended" />
                <UBadge :color="SUBSCRIPTION_STATE_COLORS[b.subscription.state]" variant="subtle" size="sm" :label="b.subscription.plan ? `${b.subscription.plan.name} · ${SUBSCRIPTION_STATE_LABELS[b.subscription.state]}` : SUBSCRIPTION_STATE_LABELS[b.subscription.state]" />
              </p>
              <p class="text-xs text-muted">{{ BUSINESS_TYPE_LABELS[b.businessType] }} · {{ b.city }} · {{ b.email }}<template v-if="b.kraPin"> · {{ b.kraPin }}</template></p>
              <p v-if="b.statusReason && b.status !== 'ACTIVE'" class="text-xs text-error mt-0.5">{{ b.statusReason }}</p>
            </NuxtLink>
            <div class="text-xs text-muted tabular">{{ b.branchCount }} branch{{ b.branchCount === 1 ? '' : 'es' }} · {{ b.userCount }} user{{ b.userCount === 1 ? '' : 's' }} · joined {{ formatDate(b.createdAt) }}</div>
            <div class="flex gap-1.5">
              <UButton :to="`/platform/businesses/${b.id}`" color="neutral" variant="ghost" size="sm" label="Open" trailing-icon="i-lucide-chevron-right" />
              <UButton :color="b.status === 'ACTIVE' ? 'error' : 'success'" variant="soft" size="sm" :label="b.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'" @click="target = b" />
            </div>
          </li>
        </ul>
        <template v-if="list && list.pageCount > 1" #footer>
          <div class="flex justify-end"><UPagination v-model:page="page" :total="list.total" :items-per-page="list.pageSize" /></div>
        </template>
      </UCard>
      <PlatformStatusModal :business="target" @close="target = null" @changed="refresh()" />
    </template>
  </AppPage>
</template>
