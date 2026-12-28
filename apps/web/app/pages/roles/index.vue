<script setup lang="ts">
import type { RoleRow } from '~/composables/useRoles';

definePageMeta({ permissions: ['roles.manage'] });
useHead({ title: 'Roles & permissions · Bunora' });

const session = useSessionStore();
const toast = useToast();
const confirm = useConfirm();
const { data: roles, refresh, status } = useRoles();
const { data: catalogue } = usePermissionCatalogue();

const selectedId = ref<string | null>(null);
const creating = ref(false);
const draft = ref({ name: '', description: '', permissions: [] as string[] });
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const selected = computed(() => roles.value.find((r) => r.id === selectedId.value) ?? null);
watch(roles, (list) => { if (!creating.value && !selected.value && list.length) select(list[0]!); }, { immediate: true });

function select(role: RoleRow) {
  creating.value = false;
  selectedId.value = role.id;
  draft.value = { name: role.name, description: role.description ?? '', permissions: [...role.permissions] };
  errors.value = {};
}
function startCreate(from?: RoleRow) {
  creating.value = true;
  selectedId.value = null;
  draft.value = from
    ? { name: `${from.name} (copy)`, description: from.description ?? '', permissions: from.permissions.filter((p) => session.me?.permissions.includes(p as never)) }
    : { name: '', description: '', permissions: [] };
  errors.value = {};
}

const locked = computed(() => !creating.value && !!selected.value?.isLocked);
const dirty = computed(() => {
  if (creating.value) return true;
  const r = selected.value;
  if (!r) return false;
  return r.name !== draft.value.name || (r.description ?? '') !== draft.value.description || [...r.permissions].sort().join() !== [...draft.value.permissions].sort().join();
});

async function save() {
  if (saving.value) return;
  errors.value = {};
  if (draft.value.name.trim().length < 2) errors.value.name = 'Enter the role name';
  if (!draft.value.permissions.length) errors.value.permissions = 'Select at least one permission';
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const body = { name: draft.value.name, description: draft.value.description || undefined, permissions: draft.value.permissions };
    const saved = creating.value
      ? await useApi()<RoleRow>('/roles', { method: 'POST', body })
      : await useApi()<RoleRow>(`/roles/${selectedId.value}`, { method: 'PUT', body });
    toast.add({ title: creating.value ? 'Role created' : 'Role updated', description: 'Changes apply to everyone with this role on their next action.', color: 'success' });
    creating.value = false;
    await refresh();
    selectedId.value = saved.id;
    const fresh = roles.value.find((r) => r.id === saved.id);
    if (fresh) select(fresh);
  } catch (e) {
    const err = toApiError(e);
    if (err.fieldErrors) errors.value = { ...err.fieldErrors };
    toast.add({ title: 'Could not save role', description: err.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const r = selected.value;
  if (!r) return;
  const ok = await confirm({ title: `Delete “${r.name}”?`, description: 'This cannot be undone. Roles that are still assigned to employees cannot be deleted.', confirmLabel: 'Delete role', danger: true });
  if (!ok) return;
  try {
    await useApi()(`/roles/${r.id}`, { method: 'DELETE' });
    toast.add({ title: 'Role deleted', color: 'success' });
    selectedId.value = null;
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not delete role', description: toApiError(e).message, color: 'error' });
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Roles & permissions">
        <template #right><UButton icon="i-lucide-plus" label="New role" @click="startCreate()" /></template>
      </PageHeader>
    </template>
    <template #body>
      <div class="grid gap-5 lg:grid-cols-[18rem_1fr] items-start">
        <nav aria-label="Roles" class="space-y-1.5 lg:sticky lg:top-0">
          <template v-if="status === 'pending' && !roles.length">
            <USkeleton v-for="i in 5" :key="i" class="h-14 rounded-lg" />
          </template>
          <button
            v-for="r in roles"
            :key="r.id"
            type="button"
            class="w-full text-left rounded-lg px-3 py-2.5 ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            :class="r.id === selectedId && !creating ? 'ring-primary bg-primary/5' : 'ring-default hover:bg-elevated/60'"
            @click="select(r)"
          >
            <span class="flex items-center gap-2 text-sm font-medium text-highlighted">
              {{ r.name }}
              <UIcon v-if="r.isLocked" name="i-lucide-lock" class="size-3.5 text-muted" aria-label="Locked" />
            </span>
            <span class="text-xs text-muted">{{ r.permissions.length }} permissions · {{ r.userCount }} {{ r.userCount === 1 ? 'employee' : 'employees' }}</span>
          </button>
          <button v-if="creating" type="button" class="w-full text-left rounded-lg px-3 py-2.5 ring-1 ring-primary bg-primary/5">
            <span class="text-sm font-medium text-highlighted">{{ draft.name || 'New role' }}</span>
            <span class="block text-xs text-muted">Not saved yet</span>
          </button>
        </nav>

        <div v-if="creating || selected" class="space-y-4 min-w-0">
          <UCard>
            <UAlert v-if="locked" class="mb-4" color="neutral" variant="subtle" icon="i-lucide-lock" title="This role cannot be changed" description="The Business Owner role always has every permission so the business can never be locked out." />
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Role name" :error="errors.name" required>
                <UInput v-model="draft.name" class="w-full" :disabled="locked" />
              </UFormField>
              <UFormField label="Description" :error="errors.description" hint="Optional">
                <UInput v-model="draft.description" class="w-full" :disabled="locked" placeholder="What this role is for" />
              </UFormField>
            </div>
            <template v-if="!locked" #footer>
              <div class="flex flex-wrap items-center gap-2">
                <UButton v-if="!creating && selected && !selected.isLocked" color="error" variant="ghost" icon="i-lucide-trash-2" label="Delete" :disabled="selected.userCount > 0" :title="selected.userCount > 0 ? 'Reassign its employees first' : undefined" @click="remove" />
                <UButton v-if="!creating && selected" color="neutral" variant="ghost" icon="i-lucide-copy" label="Duplicate" @click="startCreate(selected)" />
                <div class="flex-1" />
                <UButton v-if="creating" color="neutral" variant="ghost" label="Cancel" @click="roles[0] && select(roles[0])" />
                <UButton :disabled="!dirty" :loading="saving" :label="creating ? 'Create role' : 'Save changes'" @click="save" />
              </div>
            </template>
          </UCard>
          <UAlert v-if="errors.permissions" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="errors.permissions" />
          <PermissionPicker v-model:selected="draft.permissions" :groups="catalogue" mode="role" :grantable="session.me?.permissions ?? []" :disabled="locked" />
        </div>
      </div>
    </template>
  </AppPage>
</template>
