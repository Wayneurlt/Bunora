<script setup lang="ts">
import { LOCATION_TYPE_LABELS, type LocationType } from '@bunora/shared';

definePageMeta({ permissions: ['branches.view'] });

interface BranchDetail {
  id: string; code: string; name: string; address: string | null; city: string | null; phone: string | null; email: string | null;
  isHeadOffice: boolean; isActive: boolean; createdAt: string;
  locations: { id: string; name: string; code: string; type: LocationType; isDefault: boolean; isActive: boolean }[];
  moneyAccounts: { id: string; name: string; type: string; isActive: boolean }[];
  staff: { id: string; fullName: string; jobTitle: string | null; status: string; allBranches: boolean; roles: string[] }[];
}

const route = useRoute();
const session = useSessionStore();
const id = computed(() => String(route.params.id));
const { data, error, refresh } = useAsyncData(() => `branch-${id.value}`, () => useApi()<BranchDetail>(`/branches/${id.value}`), { watch: [id] });
useHead(() => ({ title: `${data.value?.name ?? 'Branch'} · Bunora` }));

const canManage = computed(() => session.can('branches.manage'));
const editing = ref(false);
const locationOpen = ref(false);
const editingLocation = ref<BranchDetail['locations'][number] | null>(null);
function openLocation(l: BranchDetail['locations'][number] | null) {
  editingLocation.value = l;
  locationOpen.value = true;
}
const moneyIcons: Record<string, string> = { TILL: 'i-lucide-calculator', CASH: 'i-lucide-banknote', PETTY_CASH: 'i-lucide-wallet', BANK: 'i-lucide-landmark', MOBILE_MONEY: 'i-lucide-smartphone' };
const moneyLabels: Record<string, string> = { TILL: 'POS till', CASH: 'Cash', PETTY_CASH: 'Petty cash', BANK: 'Bank', MOBILE_MONEY: 'M-Pesa' };
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="data?.name ?? 'Branch'">
        <template #right>
          <UButton v-if="canManage && data" icon="i-lucide-pencil" color="neutral" variant="outline" label="Edit branch" @click="editing = true" />
        </template>
      </PageHeader>
      <PageToolbar>
        <UBreadcrumb :items="[{ label: 'Branches', to: '/branches', icon: 'i-lucide-store' }, { label: data?.name ?? '…' }]" />
      </PageToolbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="toApiError(error).statusCode === 403 ? 'No access to this branch' : 'Branch not found'" :description="toApiError(error).message" :actions="[{ label: 'Back to branches', to: '/branches' }]" />
      <USkeleton v-else-if="!data" class="h-64 rounded-lg" />
      <div v-else class="grid gap-4 xl:grid-cols-3">
        <div class="xl:col-span-2 space-y-4">
          <SectionCard title="Stock locations" description="Where stock is physically held in this branch" icon="i-lucide-warehouse">
            <template #actions>
              <UButton v-if="canManage" size="sm" icon="i-lucide-plus" label="Add location" color="neutral" variant="outline" @click="openLocation(null)" />
            </template>
            <ul class="divide-y divide-default">
              <li v-for="l in data.locations" :key="l.id" class="flex items-center gap-3 py-3" :class="{ 'opacity-60': !l.isActive }">
                <UIcon :name="l.type === 'WAREHOUSE' ? 'i-lucide-warehouse' : l.type === 'STORE' ? 'i-lucide-archive' : 'i-lucide-shopping-cart'" class="size-5 text-muted shrink-0" />
                <div class="flex-1 min-w-0">
                  <p class="text-sm font-medium truncate">{{ l.name }}</p>
                  <p class="text-xs text-muted"><span class="font-mono">{{ l.code }}</span> · {{ LOCATION_TYPE_LABELS[l.type] }}</p>
                </div>
                <UBadge v-if="l.isDefault" color="primary" variant="subtle" icon="i-lucide-star" label="Default" size="sm" />
                <UBadge v-if="!l.isActive" color="neutral" variant="subtle" label="Inactive" size="sm" />
                <UButton v-if="canManage" size="sm" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`Edit ${l.name}`" @click="openLocation(l)" />
              </li>
            </ul>
          </SectionCard>
          <SectionCard title="Staff with access" :description="`${data.staff.length} people can work in this branch`" icon="i-lucide-users">
            <UEmpty v-if="!data.staff.length" icon="i-lucide-user-plus" title="No staff assigned" size="sm" />
            <ul v-else class="divide-y divide-default">
              <li v-for="s in data.staff" :key="s.id" class="flex items-center gap-3 py-2.5">
                <UAvatar :text="initials(s.fullName)" size="sm" />
                <div class="flex-1 min-w-0">
                  <NuxtLink v-if="session.can('users.view')" :to="`/employees/${s.id}`" class="text-sm font-medium hover:text-primary truncate block">{{ s.fullName }}</NuxtLink>
                  <p v-else class="text-sm font-medium truncate">{{ s.fullName }}</p>
                  <p class="text-xs text-muted truncate">{{ s.roles.join(', ') }}<template v-if="s.allBranches"> · all branches</template></p>
                </div>
                <UBadge v-if="s.status !== 'ACTIVE'" color="error" variant="subtle" label="Suspended" size="sm" />
              </li>
            </ul>
          </SectionCard>
        </div>
        <div class="space-y-4">
          <SectionCard title="Details" icon="i-lucide-info">
            <dl class="space-y-3 text-sm">
              <div><dt class="text-xs text-muted">Code</dt><dd class="font-mono">{{ data.code }}</dd></div>
              <div><dt class="text-xs text-muted">Status</dt><dd><UBadge :color="data.isActive ? 'success' : 'neutral'" variant="subtle" :label="data.isActive ? 'Active' : 'Inactive'" /> <UBadge v-if="data.isHeadOffice" color="secondary" variant="subtle" label="Head office" /></dd></div>
              <div><dt class="text-xs text-muted">Address</dt><dd>{{ [data.address, data.city].filter(Boolean).join(', ') || '—' }}</dd></div>
              <div><dt class="text-xs text-muted">Phone</dt><dd>{{ data.phone ?? '—' }}</dd></div>
              <div><dt class="text-xs text-muted">Email</dt><dd>{{ data.email ?? '—' }}</dd></div>
              <div><dt class="text-xs text-muted">Opened in Bunora</dt><dd>{{ formatDate(data.createdAt) }}</dd></div>
            </dl>
          </SectionCard>
          <SectionCard title="Cash points" description="Tills and cash accounts for this branch" icon="i-lucide-wallet">
            <ul class="divide-y divide-default">
              <li v-for="m in data.moneyAccounts" :key="m.id" class="flex items-center gap-3 py-2 text-sm">
                <UIcon :name="moneyIcons[m.type] ?? 'i-lucide-wallet'" class="size-4 text-muted" />
                <span class="flex-1 truncate">{{ m.name }}</span>
                <span class="text-xs text-muted">{{ moneyLabels[m.type] ?? m.type }}</span>
              </li>
            </ul>
          </SectionCard>
        </div>
      </div>
      <BranchFormModal v-if="data" v-model:open="editing" :branch="data" @saved="() => { refresh(); session.fetchMe(); }" />
      <LocationFormModal v-if="data" v-model:open="locationOpen" :branch-id="data.id" :location="editingLocation" @saved="refresh()" />
    </template>
  </AppPage>
</template>
