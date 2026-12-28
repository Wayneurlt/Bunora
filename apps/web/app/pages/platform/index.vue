<script setup lang="ts">
import { BUSINESS_TYPE_LABELS } from '@bunora/shared';

definePageMeta({ platformAdmin: true });
useHead({ title: 'Platform · Bunora' });

interface Page<T> { items: T[]; total: number; page: number; pageSize: number; pageCount: number }
interface BusinessRow { id: string; name: string; businessType: keyof typeof BUSINESS_TYPE_LABELS; city: string; email: string; phone: string; kraPin: string | null; status: 'ACTIVE' | 'SUSPENDED'; statusReason: string | null; createdAt: string; branchCount: number; userCount: number }
interface Overview { businesses: number; activeBusinesses: number; suspendedBusinesses: number; users: number; logins24h: number; failedLogins24h: number }
interface ActivityRow { id: string; action: string; summary: string; createdAt: string; business: { name: string } | null }

const toast = useToast();
const api = useApi();
const search = ref('');
const debounced = refDebounced(search, 300);
const page = ref(1);
watch(debounced, () => { page.value = 1; });
const { data: overview, refresh: refreshOverview } = useAsyncData('platform-overview', () => api<Overview>('/platform/overview'));
const { data: list, status, refresh } = useAsyncData('platform-businesses', () => api<Page<BusinessRow>>('/platform/businesses', { query: { page: page.value, pageSize: 20, search: debounced.value || undefined } }), { watch: [page, debounced] });
const { data: activity, refresh: refreshActivity } = useAsyncData('platform-activity', () => api<Page<ActivityRow>>('/platform/activity', { query: { pageSize: 10 } }));

const target = ref<BusinessRow | null>(null);
const reason = ref('');
const saving = ref(false);
function openStatus(b: BusinessRow) { target.value = b; reason.value = ''; }
async function applyStatus() {
  const b = target.value;
  if (!b || saving.value) return;
  const suspend = b.status === 'ACTIVE';
  saving.value = true;
  try {
    await api(`/platform/businesses/${b.id}/status`, { method: 'PUT', body: { status: suspend ? 'SUSPENDED' : 'ACTIVE', reason: reason.value || undefined } });
    toast.add({ title: suspend ? `${b.name} suspended` : `${b.name} reactivated`, color: 'success' });
    target.value = null;
    await Promise.all([refresh(), refreshOverview(), refreshActivity()]);
  } catch (e) {
    toast.add({ title: 'Could not change status', description: toApiError(e).message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Platform administration">
      </PageHeader>
    </template>
    <template #body>
      <div class="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatTile label="Businesses" :value="overview ? formatNumber(overview.businesses) : ''" :loading="!overview" icon="i-lucide-building-2" />
        <StatTile label="Suspended" :value="overview ? formatNumber(overview.suspendedBusinesses) : ''" :loading="!overview" icon="i-lucide-ban" />
        <StatTile label="Employee accounts" :value="overview ? formatNumber(overview.users) : ''" :loading="!overview" icon="i-lucide-users" />
        <StatTile label="Sign-ins (24 h)" :value="overview ? formatNumber(overview.logins24h) : ''" :loading="!overview" :hint="overview ? `${formatNumber(overview.failedLogins24h)} failed` : undefined" icon="i-lucide-log-in" />
      </div>

      <div class="grid gap-5 xl:grid-cols-[1fr_22rem] items-start">
        <UCard :ui="{ body: 'p-0 sm:p-0', header: 'flex flex-wrap items-center gap-3 justify-between' }">
          <template #header>
            <h2 class="text-sm font-semibold">Businesses</h2>
            <UInput v-model="search" icon="i-lucide-search" placeholder="Name, email or KRA PIN" class="w-full sm:w-64" aria-label="Search businesses" />
          </template>
          <div v-if="status === 'pending' && !list" class="p-4 space-y-3"><USkeleton v-for="i in 5" :key="i" class="h-12" /></div>
          <UEmpty v-else-if="!list?.items.length" icon="i-lucide-building-2" title="No businesses found" class="py-12" />
          <ul v-else class="divide-y divide-default">
            <li v-for="b in list.items" :key="b.id" class="flex flex-wrap items-center gap-3 px-4 py-3">
              <div class="flex-1 min-w-56">
                <p class="text-sm font-medium text-highlighted flex items-center gap-2">
                  {{ b.name }}
                  <UBadge :color="b.status === 'ACTIVE' ? 'success' : 'error'" variant="subtle" size="sm" :label="b.status === 'ACTIVE' ? 'Active' : 'Suspended'" />
                </p>
                <p class="text-xs text-muted">{{ BUSINESS_TYPE_LABELS[b.businessType] }} · {{ b.city }} · {{ b.email }}<template v-if="b.kraPin"> · {{ b.kraPin }}</template></p>
                <p v-if="b.statusReason" class="text-xs text-error mt-0.5">{{ b.statusReason }}</p>
              </div>
              <div class="text-xs text-muted tabular">{{ b.branchCount }} branches · {{ b.userCount }} users · joined {{ formatDate(b.createdAt) }}</div>
              <UButton :color="b.status === 'ACTIVE' ? 'error' : 'success'" variant="soft" size="sm" :label="b.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'" @click="openStatus(b)" />
            </li>
          </ul>
          <template v-if="list && list.pageCount > 1" #footer>
            <div class="flex justify-end"><UPagination v-model:page="page" :total="list.total" :items-per-page="list.pageSize" /></div>
          </template>
        </UCard>

        <SectionCard title="Recent platform activity" icon="i-lucide-activity">
          <UEmpty v-if="!activity?.items.length" icon="i-lucide-activity" title="Nothing yet" size="sm" />
          <ul v-else class="space-y-3">
            <li v-for="a in activity.items" :key="a.id" class="text-sm">
              <p class="text-highlighted">{{ a.business?.name ?? 'Business' }}</p>
              <p class="text-xs text-muted">{{ a.summary }} · {{ timeAgo(a.createdAt) }}</p>
            </li>
          </ul>
        </SectionCard>
      </div>

      <UModal :open="!!target" :title="target?.status === 'ACTIVE' ? `Suspend ${target?.name}?` : `Reactivate ${target?.name}?`" :description="target?.status === 'ACTIVE' ? 'All of its employees are signed out immediately and cannot sign in. No data is deleted.' : 'Its employees will be able to sign in again.'" @update:open="(v) => { if (!v) target = null }">
        <template #body>
          <UFormField label="Reason" hint="Optional" help="Visible to platform administrators and recorded in the audit trail.">
            <UTextarea v-model="reason" :rows="2" class="w-full" maxlength="240" />
          </UFormField>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="target = null" />
            <UButton :color="target?.status === 'ACTIVE' ? 'error' : 'primary'" :loading="saving" :label="target?.status === 'ACTIVE' ? 'Suspend business' : 'Reactivate business'" @click="applyStatus" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
