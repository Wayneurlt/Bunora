<script setup lang="ts">
import type { PlatformAdmin, PlatformSecurity } from '~/types/platform';

definePageMeta({ platformAdmin: true });
useHead({ title: 'Team & security · Platform · Bunora' });

const api = useApi();
const toast = useToast();
const { data: admins, refresh: refreshAdmins } = useAsyncData('platform-admins', () => api<PlatformAdmin[]>('/platform/admins'));
const { data: security, refresh: refreshSecurity } = useAsyncData('platform-security', () => api<PlatformSecurity>('/platform/security'));

const REASONS: Record<string, string> = {
  BAD_PASSWORD: 'Wrong password',
  BAD_PASSWORD_LOCKED: 'Wrong password, account locked',
  LOCKED: 'Tried while locked',
  UNKNOWN_EMAIL: 'No account with this email',
  SUSPENDED: 'Account suspended',
  BUSINESS_SUSPENDED: 'Business suspended',
};
const reasonLabel = (r: string | null) => (r ? (REASONS[r] ?? r.replace(/_/g, ' ').toLowerCase()) : 'Failed');
const activeAdmins = computed(() => (admins.value ?? []).filter((a) => a.status === 'ACTIVE').length);

/* Add an administrator */
const addOpen = ref(false);
const form = reactive({ fullName: '', email: '', temporaryPassword: '' });
const adding = ref(false);
const fieldErrors = ref<Record<string, string>>({});
function generate() {
  const words = ['Simba', 'Tembo', 'Twiga', 'Duma', 'Kifaru', 'Nyati', 'Chui', 'Pundamilia'];
  const n = new Uint32Array(2);
  crypto.getRandomValues(n);
  form.temporaryPassword = `${words[n[0]! % words.length]}${1000 + (n[1]! % 9000)}`;
}
function openAdd() {
  form.fullName = '';
  form.email = '';
  form.temporaryPassword = '';
  fieldErrors.value = {};
  addOpen.value = true;
}
async function add() {
  if (adding.value) return;
  adding.value = true;
  fieldErrors.value = {};
  try {
    await api('/platform/admins', { method: 'POST', body: { ...form } });
    toast.add({ title: `${form.fullName} added`, description: 'Share the temporary password privately. They must change it when they first sign in.', color: 'success' });
    addOpen.value = false;
    await refreshAdmins();
  } catch (e) {
    const err = toApiError(e);
    fieldErrors.value = err.fieldErrors ?? {};
    toast.add({ title: 'Could not add the administrator', description: err.message, color: 'error' });
  } finally {
    adding.value = false;
  }
}

/* Remove or restore access */
const accessTarget = ref<PlatformAdmin | null>(null);
const changing = ref(false);
async function changeAccess() {
  const a = accessTarget.value;
  if (!a || changing.value) return;
  changing.value = true;
  const remove = a.status === 'ACTIVE';
  try {
    await api(`/platform/admins/${a.id}/status`, { method: 'PUT', body: { status: remove ? 'SUSPENDED' : 'ACTIVE' } });
    toast.add({ title: remove ? `${a.fullName} can no longer sign in` : `${a.fullName} can sign in again`, color: 'success' });
    accessTarget.value = null;
    await refreshAdmins();
  } catch (e) {
    toast.add({ title: 'Could not change access', description: toApiError(e).message, color: 'error' });
  } finally {
    changing.value = false;
  }
}

const resetTarget = ref<PlatformAdmin | null>(null);

async function unlock(u: { id: string; fullName: string }) {
  try {
    await api(`/platform/users/${u.id}/unlock`, { method: 'POST' });
    toast.add({ title: `${u.fullName} can sign in again`, color: 'success' });
    await Promise.all([refreshSecurity(), refreshAdmins()]);
  } catch (e) {
    toast.add({ title: 'Could not unlock', description: toApiError(e).message, color: 'error' });
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Team & security" description="Who can run the platform, and sign-in problems across Bunora.">
        <template #right>
          <UButton icon="i-lucide-user-plus" label="Add administrator" @click="openAdd" />
        </template>
      </PageHeader>
    </template>
    <template #body>
      <div class="grid gap-3 grid-cols-2 xl:grid-cols-4">
        <StatTile label="Platform administrators" icon="i-lucide-shield-check" :loading="!admins" :value="admins ? formatNumber(activeAdmins) : ''" :hint="admins && admins.length > activeAdmins ? `${admins.length - activeAdmins} without access` : 'All active'" />
        <StatTile label="Failed sign-ins (24 h)" icon="i-lucide-shield-alert" :loading="!security" :value="security ? formatNumber(security.failed24h) : ''" :tone="security && security.failed24h >= 20 ? 'warning' : 'default'" />
        <StatTile label="Failed sign-ins (7 days)" icon="i-lucide-shield-x" :loading="!security" :value="security ? formatNumber(security.failed7d) : ''" :hint="security ? `${formatNumber(security.successful7d)} successful` : undefined" />
        <StatTile label="Locked accounts" icon="i-lucide-lock" :loading="!security" :value="security ? formatNumber(security.locked.length) : ''" :tone="security?.locked.length ? 'warning' : 'default'" :hint="security?.locked.length ? 'Unlock below, or wait for the lock to end' : 'None right now'" />
      </div>

      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        <SectionCard title="Platform administrators" icon="i-lucide-shield-check" description="They can see and manage every business account, plans and payments.">
          <USkeleton v-if="!admins" class="h-32" />
          <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
            <li v-for="a in admins" :key="a.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 sm:px-6 py-3">
              <UAvatar :alt="a.fullName" size="md" />
              <div class="flex-1 min-w-48">
                <p class="text-sm font-medium text-highlighted flex flex-wrap items-center gap-2">
                  {{ a.fullName }}
                  <UBadge v-if="a.isYou" color="primary" variant="subtle" size="sm" label="You" />
                  <UBadge v-if="a.status !== 'ACTIVE'" color="neutral" variant="subtle" size="sm" label="No access" />
                  <UBadge v-if="a.mustChangePassword" color="neutral" variant="subtle" size="sm" label="Temporary password" />
                </p>
                <p class="text-xs text-muted">{{ a.email }} · {{ a.lastLoginAt ? `signed in ${timeAgo(a.lastLoginAt)}` : 'never signed in' }}</p>
              </div>
              <div v-if="!a.isYou" class="flex gap-1.5">
                <UButton color="neutral" variant="outline" size="xs" icon="i-lucide-key-round" label="Reset password" @click="resetTarget = a" />
                <UButton :color="a.status === 'ACTIVE' ? 'error' : 'success'" variant="soft" size="xs" :label="a.status === 'ACTIVE' ? 'Remove access' : 'Restore access'" @click="accessTarget = a" />
              </div>
              <UButton v-else to="/change-password" color="neutral" variant="ghost" size="xs" icon="i-lucide-key-round" label="Change my password" />
            </li>
          </ul>
        </SectionCard>

        <SectionCard title="Locked accounts" icon="i-lucide-lock" description="Locked after too many wrong passwords. Each lock ends on its own after a while.">
          <USkeleton v-if="!security" class="h-24" />
          <UEmpty v-else-if="!security.locked.length" icon="i-lucide-lock-open" title="No locked accounts" size="sm" />
          <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
            <li v-for="l in security.locked" :key="l.id" class="flex flex-wrap items-center gap-3 px-5 sm:px-6 py-3">
              <div class="flex-1 min-w-48">
                <p class="text-sm font-medium text-highlighted">{{ l.fullName }}</p>
                <p class="text-xs text-muted">
                  {{ l.email }} ·
                  <NuxtLink v-if="l.business" :to="`/platform/businesses/${l.business.id}`" class="hover:underline">{{ l.business.name }}</NuxtLink>
                  <template v-else-if="l.isPlatformAdmin">Platform administrator</template>
                  · until {{ formatDateTime(l.lockedUntil) }}
                </p>
              </div>
              <UButton color="warning" variant="soft" size="xs" icon="i-lucide-lock-open" label="Unlock" @click="unlock(l)" />
            </li>
          </ul>
        </SectionCard>
      </div>

      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] items-start">
        <SectionCard title="Failed sign-ins" icon="i-lucide-shield-alert" description="The latest 50 in the last 7 days.">
          <USkeleton v-if="!security" class="h-40" />
          <UEmpty v-else-if="!security.recentFailures.length" icon="i-lucide-shield-check" title="No failed sign-ins this week" size="sm" />
          <div v-else class="-mx-5 sm:-mx-6 overflow-x-auto border-t border-default">
            <table class="w-full text-sm min-w-[36rem]">
              <thead class="text-xs text-muted text-left"><tr class="border-b border-default"><th class="font-medium py-2 pl-5 sm:pl-6">When</th><th class="font-medium py-2">Email</th><th class="font-medium py-2">Why</th><th class="font-medium py-2 pr-5 sm:pr-6">IP address</th></tr></thead>
              <tbody class="divide-y divide-default">
                <tr v-for="f in security.recentFailures" :key="f.id">
                  <td class="py-2 pl-5 sm:pl-6 whitespace-nowrap text-muted">{{ timeAgo(f.createdAt) }}</td>
                  <td class="py-2">
                    <span class="text-highlighted break-all">{{ f.email }}</span>
                    <span v-if="f.user?.business" class="block text-xs text-muted">{{ f.user.business.name }}</span>
                  </td>
                  <td class="py-2">{{ reasonLabel(f.reason) }}</td>
                  <td class="py-2 pr-5 sm:pr-6 font-mono text-xs text-muted">{{ f.ip ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard title="Most failed emails" icon="i-lucide-at-sign" description="Last 7 days.">
          <USkeleton v-if="!security" class="h-24" />
          <RankBars v-else :items="security.topFailedEmails.map((t) => ({ label: t.email, count: t.count }))" :unit="['failed sign-in', 'failed sign-ins']" />
        </SectionCard>
      </div>

      <UModal v-model:open="addOpen" title="Add a platform administrator" description="They will be able to see and manage every business account, plans and payments.">
        <template #body>
          <div class="space-y-4">
            <UFormField label="Full name" :error="fieldErrors.fullName" required><UInput v-model="form.fullName" class="w-full" maxlength="120" /></UFormField>
            <UFormField label="Work email" :error="fieldErrors.email" required><UInput v-model="form.email" type="email" class="w-full" autocomplete="off" /></UFormField>
            <UFormField label="Temporary password" :error="fieldErrors.temporaryPassword" required help="At least 8 characters with letters and numbers. They must change it when they first sign in.">
              <div class="flex gap-2">
                <UInput v-model="form.temporaryPassword" class="flex-1 font-mono" autocomplete="new-password" />
                <UButton color="neutral" variant="outline" icon="i-lucide-dices" label="Generate" @click="generate" />
              </div>
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="addOpen = false" />
            <UButton :loading="adding" :disabled="!form.fullName || !form.email || form.temporaryPassword.length < 8" label="Add administrator" @click="add" />
          </div>
        </template>
      </UModal>

      <UModal
        :open="!!accessTarget"
        :title="accessTarget?.status === 'ACTIVE' ? `Remove access for ${accessTarget?.fullName}?` : `Restore access for ${accessTarget?.fullName}?`"
        :description="accessTarget?.status === 'ACTIVE' ? 'They are signed out at once and cannot sign in. Their past actions stay in the audit log.' : 'They will be able to sign in and manage the platform again.'"
        @update:open="(v) => { if (!v) accessTarget = null }"
      >
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="accessTarget = null" />
            <UButton :color="accessTarget?.status === 'ACTIVE' ? 'error' : 'primary'" :loading="changing" :label="accessTarget?.status === 'ACTIVE' ? 'Remove access' : 'Restore access'" @click="changeAccess" />
          </div>
        </template>
      </UModal>

      <TempPasswordModal :person="resetTarget" :endpoint="(id) => `/platform/admins/${id}/reset-password`" @close="resetTarget = null" @done="refreshAdmins()" />
    </template>
  </AppPage>
</template>
