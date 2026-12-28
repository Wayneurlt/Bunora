<script setup lang="ts">
import type { EmployeeFormState } from '~/components/EmployeeForm.vue';

definePageMeta({ permissions: ['users.view'] });

interface EmployeeDetail {
  id: string; email: string; fullName: string; phone: string | null; jobTitle: string | null; status: 'ACTIVE' | 'SUSPENDED';
  allBranches: boolean; mustChangePassword: boolean; lastLoginAt: string | null; lockedUntil: string | null; createdAt: string;
  roles: { id: string; name: string; key: string | null }[]; branches: { id: string; name: string; code: string }[];
  permissionOverrides: { permission: string; effect: 'GRANT' | 'DENY' }[];
  recentLogins: { id: string; success: boolean; reason: string | null; ip: string | null; userAgent: string | null; createdAt: string }[];
}

const route = useRoute();
const session = useSessionStore();
const toast = useToast();
const confirm = useConfirm();
const id = computed(() => String(route.params.id));
const { data, error, refresh } = useAsyncData(() => `employee-${id.value}`, () => useApi()<EmployeeDetail>(`/users/${id.value}`), { watch: [id] });
const { data: roles } = useRoles();
const { data: catalogue } = usePermissionCatalogue();
useHead(() => ({ title: `${data.value?.fullName ?? 'Employee'} · Bunora` }));

const isSelf = computed(() => data.value?.id === session.me?.user.id);
const canManage = computed(() => session.can('users.manage') && !isSelf.value);
const canOverride = computed(() => canManage.value && session.can('roles.manage'));
const tab = ref('profile');
const tabs = computed(() => [
  { label: 'Profile & access', value: 'profile', icon: 'i-lucide-id-card' },
  { label: 'Permissions', value: 'permissions', icon: 'i-lucide-shield' },
  { label: 'Sign-in activity', value: 'activity', icon: 'i-lucide-history' },
]);

// ---- Profile form ----
const form = ref<EmployeeFormState>({ fullName: '', email: '', phone: '', jobTitle: '', roleIds: [], allBranches: false, branchIds: [] });
watch(data, (d) => {
  if (d) form.value = { fullName: d.fullName, email: d.email, phone: d.phone ?? '', jobTitle: d.jobTitle ?? '', roleIds: d.roles.map((r) => r.id), allBranches: d.allBranches, branchIds: d.branches.map((b) => b.id) };
}, { immediate: true });
const formRef = useTemplateRef<{ setErrors: (e: { name: string; message: string }[]) => void }>('profileForm');
const saving = ref(false);
async function saveProfile() {
  if (saving.value) return;
  saving.value = true;
  try {
    const body = Object.fromEntries(Object.entries(form.value).filter(([, v]) => v !== ''));
    await useApi()(`/users/${id.value}`, { method: 'PUT', body });
    toast.add({ title: 'Employee updated', color: 'success', icon: 'i-lucide-check' });
    await refresh();
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(formRef.value, err)) toast.add({ title: 'Could not save', description: err.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}

// ---- Status ----
async function toggleStatus() {
  if (!data.value) return;
  const suspend = data.value.status === 'ACTIVE';
  const ok = await confirm({
    title: suspend ? `Suspend ${data.value.fullName}?` : `Reactivate ${data.value.fullName}?`,
    description: suspend ? 'They will be signed out everywhere immediately and cannot sign in until reactivated. Their records are kept.' : 'They will be able to sign in again with their current password.',
    confirmLabel: suspend ? 'Suspend' : 'Reactivate',
    danger: suspend,
  });
  if (!ok) return;
  try {
    await useApi()(`/users/${id.value}/status`, { method: 'PUT', body: { status: suspend ? 'SUSPENDED' : 'ACTIVE' } });
    toast.add({ title: suspend ? 'Employee suspended' : 'Employee reactivated', color: 'success' });
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not change status', description: toApiError(e).message, color: 'error' });
  }
}

// ---- Reset password ----
const resetOpen = ref(false);
const tempPassword = ref('');
const resetting = ref(false);
async function resetPassword() {
  if (resetting.value) return;
  resetting.value = true;
  try {
    await useApi()(`/users/${id.value}/reset-password`, { method: 'POST', body: { temporaryPassword: tempPassword.value } });
    toast.add({ title: 'Password reset', description: 'They have been signed out and must choose a new password at next sign-in.', color: 'success' });
    resetOpen.value = false;
    tempPassword.value = '';
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not reset password', description: toApiError(e).message, color: 'error' });
  } finally {
    resetting.value = false;
  }
}

// ---- Permission overrides ----
const overrides = ref<Record<string, 'GRANT' | 'DENY'>>({});
watch(data, (d) => { if (d) overrides.value = Object.fromEntries(d.permissionOverrides.map((o) => [o.permission, o.effect])); }, { immediate: true });
const inherited = computed(() => {
  const ids = new Set(data.value?.roles.map((r) => r.id));
  return [...new Set(roles.value.filter((r) => ids.has(r.id)).flatMap((r) => r.permissions))];
});
const overridesDirty = computed(() => JSON.stringify(Object.entries(overrides.value).sort()) !== JSON.stringify((data.value?.permissionOverrides ?? []).map((o) => [o.permission, o.effect]).sort()));
const savingOverrides = ref(false);
async function saveOverrides() {
  if (savingOverrides.value) return;
  savingOverrides.value = true;
  try {
    await useApi()(`/users/${id.value}/permissions`, { method: 'PUT', body: { overrides: Object.entries(overrides.value).map(([permission, effect]) => ({ permission, effect })) } });
    toast.add({ title: 'Permissions saved', description: 'Changes apply to their next action.', color: 'success' });
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not save permissions', description: toApiError(e).message, color: 'error' });
  } finally {
    savingOverrides.value = false;
  }
}

const statusInfo = computed(() => {
  const d = data.value;
  if (!d) return null;
  if (d.status === 'SUSPENDED') return { color: 'error' as const, label: 'Suspended' };
  if (d.lockedUntil && new Date(d.lockedUntil) > new Date()) return { color: 'warning' as const, label: `Locked until ${formatDateTime(d.lockedUntil)}` };
  if (d.mustChangePassword) return { color: 'info' as const, label: 'Awaiting first sign-in' };
  return { color: 'success' as const, label: 'Active' };
});
const reasonLabels: Record<string, string> = { BAD_PASSWORD: 'Wrong password', BAD_PASSWORD_LOCKED: 'Wrong password — account locked', LOCKED: 'Account locked', SUSPENDED: 'Account suspended', BUSINESS_SUSPENDED: 'Business suspended', UNKNOWN_EMAIL: 'Unknown email' };
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="data?.fullName ?? 'Employee'">
        <template #right>
          <template v-if="canManage && data">
            <UButton color="neutral" variant="outline" icon="i-lucide-key-round" label="Reset password" class="hidden sm:flex" @click="resetOpen = true" />
            <UButton :color="data.status === 'ACTIVE' ? 'error' : 'success'" variant="soft" :icon="data.status === 'ACTIVE' ? 'i-lucide-user-x' : 'i-lucide-user-check'" :label="data.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'" @click="toggleStatus" />
          </template>
        </template>
      </PageHeader>
      <PageToolbar>
        <UBreadcrumb :items="[{ label: 'Employees', to: '/employees', icon: 'i-lucide-users' }, { label: data?.fullName ?? '…' }]" />
      </PageToolbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Employee not available" :description="toApiError(error).message" :actions="[{ label: 'Back to employees', to: '/employees' }]" />
      <USkeleton v-else-if="!data" class="h-72 rounded-lg" />
      <div v-else class="space-y-5">
        <div class="flex flex-wrap items-center gap-4">
          <UAvatar :text="initials(data.fullName)" size="3xl" />
          <div class="min-w-0">
            <h1 class="text-lg font-semibold text-highlighted">{{ data.fullName }}</h1>
            <p class="text-sm text-muted">{{ data.jobTitle ?? data.roles.map((r) => r.name).join(', ') }} · {{ data.email }}</p>
            <div class="flex flex-wrap gap-1.5 mt-1.5">
              <UBadge v-if="statusInfo" :color="statusInfo.color" variant="subtle" :label="statusInfo.label" />
              <UBadge color="neutral" variant="outline" :label="`Last sign-in ${timeAgo(data.lastLoginAt)}`" />
              <UBadge v-if="isSelf" color="primary" variant="subtle" label="You" />
            </div>
          </div>
        </div>

        <UTabs v-model="tab" :items="tabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" class="self-start" />

        <UCard v-if="tab === 'profile'">
          <UAlert v-if="isSelf" class="mb-4" color="neutral" variant="subtle" icon="i-lucide-info" description="You cannot change your own roles or status. Ask another owner or manager." />
          <EmployeeForm ref="profileForm" v-model="form" mode="edit" form-id="profile-form" @submit="saveProfile" />
          <template v-if="session.can('users.manage') && !isSelf" #footer>
            <div class="flex justify-end"><UButton type="submit" form="profile-form" :loading="saving" label="Save changes" /></div>
          </template>
        </UCard>

        <div v-else-if="tab === 'permissions'" class="space-y-4">
          <UAlert color="neutral" variant="subtle" icon="i-lucide-shield-question" description="Employees get permissions from their roles. Use “Allow” or “Block” to make an exception for this person only — a block always wins." />
          <PermissionPicker v-model:overrides="overrides" :groups="catalogue" mode="override" :inherited="inherited" :grantable="session.me?.permissions ?? []" :disabled="!canOverride" />
          <div v-if="canOverride" class="sticky bottom-0 flex justify-end gap-2 py-3 bg-default/80 backdrop-blur">
            <UButton color="neutral" variant="ghost" label="Discard" :disabled="!overridesDirty" @click="overrides = Object.fromEntries(data.permissionOverrides.map((o) => [o.permission, o.effect]))" />
            <UButton :disabled="!overridesDirty" :loading="savingOverrides" label="Save permissions" @click="saveOverrides" />
          </div>
        </div>

        <UCard v-else>
          <UEmpty v-if="!data.recentLogins.length" icon="i-lucide-history" title="No sign-ins yet" size="sm" />
          <ul v-else class="divide-y divide-default">
            <li v-for="l in data.recentLogins" :key="l.id" class="flex items-center gap-3 py-2.5 text-sm">
              <UIcon :name="l.success ? 'i-lucide-log-in' : 'i-lucide-shield-alert'" :class="l.success ? 'text-success' : 'text-error'" class="size-4 shrink-0" />
              <div class="flex-1 min-w-0">
                <p>{{ l.success ? 'Signed in' : reasonLabels[l.reason ?? ''] ?? 'Failed sign-in' }}</p>
                <p class="text-xs text-muted truncate">{{ describeUserAgent(l.userAgent) }} · {{ l.ip ?? 'unknown IP' }}</p>
              </div>
              <span class="text-xs text-muted shrink-0" :title="formatDateTime(l.createdAt)">{{ timeAgo(l.createdAt) }}</span>
            </li>
          </ul>
        </UCard>
      </div>

      <UModal v-model:open="resetOpen" title="Reset password" :description="`Set a temporary password for ${data?.fullName}. They will be signed out and must change it at next sign-in.`">
        <template #body>
          <UFormField label="Temporary password" help="At least 8 characters with letters and numbers.">
            <UInput v-model="tempPassword" class="w-full font-mono" autocomplete="new-password" />
          </UFormField>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="resetOpen = false" />
            <UButton :disabled="tempPassword.length < 8" :loading="resetting" label="Reset password" @click="resetPassword" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
