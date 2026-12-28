<script setup lang="ts">
import { LOCATION_TYPE_LABELS } from '@bunora/shared';

definePageMeta({ permissions: ['branches.view'] });
useHead({ title: 'Branches · Bunora' });

interface BranchRow {
  id: string; code: string; name: string; address: string | null; city: string | null; phone: string | null; email: string | null;
  isHeadOffice: boolean; isActive: boolean; staffCount: number;
  locations: { id: string; name: string; type: keyof typeof LOCATION_TYPE_LABELS; isDefault: boolean; isActive: boolean }[];
}

const session = useSessionStore();
const showInactive = ref(false);
const { data, status, error, refresh } = useAsyncData('branches', () => useApi()<BranchRow[]>('/branches', { query: { includeInactive: showInactive.value } }), { watch: [showInactive] });
const creating = ref(false);
const canManage = computed(() => session.can('branches.manage'));

async function onSaved(b: { id: string }) {
  await session.fetchMe();
  await navigateTo(`/branches/${b.id}`);
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Branches">
        <template #right>
          <UButton v-if="canManage" icon="i-lucide-plus" label="New branch" @click="creating = true" />
        </template>
      </PageHeader>
      <PageToolbar>
        <template #left>
          <USwitch v-model="showInactive" label="Show inactive branches" size="sm" />
        </template>
      </PageToolbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="toApiError(error).message" />
      <div v-else-if="status === 'pending' && !data" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <USkeleton v-for="i in 3" :key="i" class="h-48 rounded-lg" />
      </div>
      <UEmpty v-else-if="!data?.length" icon="i-lucide-store" title="No branches" description="Create a branch to start trading from a new location." :actions="canManage ? [{ label: 'New branch', icon: 'i-lucide-plus', onClick: () => { creating = true } }] : []" />
      <div v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <NuxtLink
          v-for="b in data"
          :key="b.id"
          :to="`/branches/${b.id}`"
          class="group rounded-lg bg-default ring-1 ring-default p-5 flex flex-col gap-4 hover:ring-primary/50 transition focus-visible:outline-2 focus-visible:outline-primary"
          :class="{ 'opacity-60': !b.isActive }"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary shrink-0">
                <UIcon :name="b.isHeadOffice ? 'i-lucide-building-2' : 'i-lucide-store'" class="size-5" />
              </span>
              <span class="min-w-0">
                <span class="block font-semibold text-highlighted truncate group-hover:text-primary">{{ b.name }}</span>
                <span class="block text-xs text-muted font-mono">{{ b.code }}</span>
              </span>
            </div>
            <div class="flex gap-1 shrink-0">
              <UBadge v-if="b.isHeadOffice" color="secondary" variant="subtle" label="Head office" size="sm" />
              <UBadge v-if="!b.isActive" color="neutral" variant="subtle" label="Inactive" size="sm" />
            </div>
          </div>
          <p class="text-sm text-muted flex items-center gap-1.5 truncate"><UIcon name="i-lucide-map-pin" class="size-3.5 shrink-0" />{{ [b.address, b.city].filter(Boolean).join(', ') || 'No address' }}</p>
          <div class="flex flex-wrap gap-1.5">
            <UBadge v-for="l in b.locations.filter((x) => x.isActive)" :key="l.id" color="neutral" variant="outline" size="sm" :icon="l.isDefault ? 'i-lucide-star' : undefined" :label="l.name" />
          </div>
          <div class="mt-auto pt-3 border-t border-default flex justify-between text-xs text-muted">
            <span>{{ b.locations.length }} location{{ b.locations.length === 1 ? '' : 's' }}</span>
            <span>{{ b.staffCount }} assigned staff</span>
          </div>
        </NuxtLink>
      </div>
      <BranchFormModal v-model:open="creating" @saved="onSaved" />
    </template>
  </AppPage>
</template>
