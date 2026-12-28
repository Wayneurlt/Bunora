<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui';
import type { EmployeeFormState } from '~/components/EmployeeForm.vue';

definePageMeta({ permissions: ['users.view'] });
useHead({ title: 'Employees · Bunora' });

interface EmployeeRow {
  id: string; email: string; fullName: string; phone: string | null; jobTitle: string | null; status: 'ACTIVE' | 'SUSPENDED';
  allBranches: boolean; mustChangePassword: boolean; lastLoginAt: string | null; lockedUntil: string | null;
  roles: { id: string; name: string }[]; branches: { id: string; name: string }[];
}
interface Page<T> { items: T[]; total: number; page: number; pageSize: number; pageCount: number }

const session = useSessionStore();
const toast = useToast();
const { data: roles } = useRoles();

const search = ref('');
const debounced = refDebounced(search, 300);
const statusFilter = ref<'all' | 'ACTIVE' | 'SUSPENDED'>('all');
const roleFilter = ref<string>('all');
const page = ref(1);
const sort = ref<{ field: string; order: 'asc' | 'desc' }>({ field: 'fullName', order: 'asc' });
watch([debounced, statusFilter, roleFilter], () => { page.value = 1; });

const query = computed(() => ({
  page: page.value, pageSize: 20, search: debounced.value || undefined, sort: sort.value.field, order: sort.value.order,
  status: statusFilter.value === 'all' ? undefined : statusFilter.value,
  roleId: roleFilter.value === 'all' ? undefined : roleFilter.value,
  branchId: session.branchId ?? undefined,
}));
const { data, status, error, refresh } = useAsyncData('employees', () => useApi()<Page<EmployeeRow>>('/users', { query: query.value }), { watch: [query] });

const roleItems = computed(() => [{ label: 'All roles', value: 'all' }, ...roles.value.map((r) => ({ label: r.name, value: r.id }))]);
const statusItems = [{ label: 'Any status', value: 'all' }, { label: 'Active', value: 'ACTIVE' }, { label: 'Suspended', value: 'SUSPENDED' }];

function sortBy(field: string) {
  sort.value = { field, order: sort.value.field === field && sort.value.order === 'asc' ? 'desc' : 'asc' };
}
const sortIcon = (field: string) => (sort.value.field !== field ? 'i-lucide-arrow-up-down' : sort.value.order === 'asc' ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down');

const UButton = resolveComponent('UButton');
const UBadge = resolveComponent('UBadge');
const UAvatar = resolveComponent('UAvatar');
const NuxtLink = resolveComponent('NuxtLink');
const sortHeader = (label: string, field: string) => () => h(UButton, { color: 'neutral', variant: 'ghost', label, trailingIcon: sortIcon(field), class: '-mx-2.5', onClick: () => sortBy(field) });

function statusBadge(e: EmployeeRow) {
  if (e.status === 'SUSPENDED') return h(UBadge, { color: 'error', variant: 'subtle', label: 'Suspended' });
  if (e.lockedUntil && new Date(e.lockedUntil) > new Date()) return h(UBadge, { color: 'warning', variant: 'subtle', label: 'Locked' });
  if (e.mustChangePassword) return h(UBadge, { color: 'info', variant: 'subtle', label: 'Invited' });
  return h(UBadge, { color: 'success', variant: 'subtle', label: 'Active' });
}

const columns: TableColumn<EmployeeRow>[] = [
  {
    accessorKey: 'fullName', header: sortHeader('Name', 'fullName'),
    cell: ({ row }) => h('div', { class: 'flex items-center gap-3' }, [
      h(UAvatar, { text: initials(row.original.fullName), size: 'sm' }),
      h('div', { class: 'min-w-0' }, [
        h(NuxtLink, { to: `/employees/${row.original.id}`, class: 'font-medium text-highlighted hover:text-primary' }, () => row.original.fullName),
        h('p', { class: 'text-xs text-muted truncate' }, row.original.email),
      ]),
    ]),
  },
  { id: 'roles', header: 'Roles', cell: ({ row }) => h('div', { class: 'flex flex-wrap gap-1' }, row.original.roles.map((r) => h(UBadge, { color: 'neutral', variant: 'outline', label: r.name, size: 'sm' }))) },
  { id: 'branches', header: 'Branches', cell: ({ row }) => (row.original.allBranches ? h('span', { class: 'text-sm' }, 'All branches') : h('span', { class: 'text-sm text-muted' }, row.original.branches.map((b) => b.name).join(', ') || '—')) },
  { id: 'status', header: 'Status', cell: ({ row }) => statusBadge(row.original) },
  { accessorKey: 'lastLoginAt', header: sortHeader('Last sign-in', 'lastLoginAt'), cell: ({ row }) => h('span', { class: 'text-sm text-muted', title: formatDateTime(row.original.lastLoginAt) }, timeAgo(row.original.lastLoginAt)) },
];

// ---- Create ----
const creating = ref(false);
const saving = ref(false);
const formRef = useTemplateRef<{ setErrors: (e: { name: string; message: string }[]) => void }>('createForm');
const blank = (): EmployeeFormState => ({ fullName: '', email: '', phone: '', jobTitle: '', roleIds: [], allBranches: false, branchIds: session.branchId ? [session.branchId] : [], temporaryPassword: '' });
const newEmployee = ref<EmployeeFormState>(blank());
function openCreate() {
  newEmployee.value = blank();
  creating.value = true;
}
async function create() {
  if (saving.value) return;
  saving.value = true;
  try {
    const body = Object.fromEntries(Object.entries(newEmployee.value).filter(([, v]) => v !== ''));
    const created = await useApi()<{ id: string; fullName: string }>('/users', { method: 'POST', body });
    toast.add({ title: `${created.fullName} added`, description: 'Share the temporary password with them privately.', color: 'success', icon: 'i-lucide-user-check' });
    creating.value = false;
    await refresh();
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(formRef.value, err)) toast.add({ title: 'Could not add employee', description: err.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Employees">
        <template #right>
          <UButton v-if="session.can('users.manage')" icon="i-lucide-user-plus" label="Add employee" @click="openCreate" />
        </template>
      </PageHeader>
      <PageToolbar>
        <template #left>
          <UInput v-model="search" icon="i-lucide-search" placeholder="Search name, email or phone" class="w-full sm:w-64" />
          <USelect v-model="roleFilter" :items="roleItems" value-key="value" class="hidden md:flex w-44" aria-label="Role" />
          <USelect v-model="statusFilter" :items="statusItems" value-key="value" class="hidden md:flex w-36" aria-label="Status" />
        </template>
        <template #right><BranchSwitcher /></template>
      </PageToolbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="toApiError(error).message" />
      <template v-else>
        <!-- Desktop / tablet -->
        <UTable
          class="hidden md:block rounded-lg ring-1 ring-default bg-default"
          :data="data?.items ?? []"
          :columns="columns"
          :loading="status === 'pending'"
          sticky
          :ui="{ th: 'text-xs uppercase tracking-wide', td: 'py-3' }"
        >
          <template #empty>
            <UEmpty icon="i-lucide-users" title="No employees found" :description="search || statusFilter !== 'all' || roleFilter !== 'all' ? 'Try a different search or filter.' : 'Add your team so they can sign in.'" />
          </template>
        </UTable>
        <!-- Mobile -->
        <div class="md:hidden space-y-2">
          <USkeleton v-if="status === 'pending' && !data" class="h-24 rounded-lg" />
          <UEmpty v-else-if="!data?.items.length" icon="i-lucide-users" title="No employees found" />
          <NuxtLink v-for="e in data?.items" :key="e.id" :to="`/employees/${e.id}`" class="flex items-center gap-3 rounded-lg ring-1 ring-default bg-default p-3">
            <UAvatar :text="initials(e.fullName)" />
            <div class="flex-1 min-w-0">
              <p class="font-medium truncate">{{ e.fullName }}</p>
              <p class="text-xs text-muted truncate">{{ e.roles.map((r) => r.name).join(', ') }}</p>
            </div>
            <component :is="statusBadge(e)" />
          </NuxtLink>
        </div>
        <div v-if="data && data.total > data.pageSize" class="flex items-center justify-between gap-3 pt-4">
          <p class="text-sm text-muted">{{ data.total }} employees</p>
          <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
        </div>
      </template>

      <UModal v-model:open="creating" title="Add employee" description="They'll sign in with their email and the temporary password." :ui="{ content: 'sm:max-w-2xl' }">
        <template #body>
          <EmployeeForm ref="createForm" v-model="newEmployee" mode="create" form-id="create-employee" @submit="create" />
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="creating = false" />
            <UButton type="submit" form="create-employee" :loading="saving" label="Add employee" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
