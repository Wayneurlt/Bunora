<script setup lang="ts">
import { employeeCreateSchema, employeeUpdateSchema } from '@bunora/shared';

export interface EmployeeFormState {
  fullName: string; email: string; phone: string; jobTitle: string;
  roleIds: string[]; allBranches: boolean; branchIds: string[]; temporaryPassword?: string;
}

const props = defineProps<{ mode: 'create' | 'edit'; formId: string }>();
const state = defineModel<EmployeeFormState>({ required: true });
const emit = defineEmits<{ submit: [] }>();

const session = useSessionStore();
const { data: roles } = useRoles();
const form = useTemplateRef('form');
defineExpose({ setErrors: (e: { name: string; message: string }[]) => form.value?.setErrors(e) });

const schema = computed(() => (props.mode === 'create' ? employeeCreateSchema : employeeUpdateSchema));
const roleItems = computed(() => roles.value.map((r) => ({ label: r.name, value: r.id, description: r.description ?? undefined })));
const branchItems = computed(() => (session.me?.branches ?? []).map((b) => ({ label: b.name, value: b.id })));
const canGrantAll = computed(() => !!session.me?.user.allBranches);

function generatePassword() {
  const words = ['Simba', 'Tembo', 'Twiga', 'Duma', 'Kifaru', 'Nyati', 'Chui', 'Pundamilia'];
  const word = words[Math.floor(Math.random() * words.length)];
  state.value.temporaryPassword = `${word}${Math.floor(1000 + Math.random() * 9000)}`;
}
</script>

<template>
  <UForm :id="formId" ref="form" :schema="schema" :state="state" class="grid gap-4 sm:grid-cols-2" @submit="emit('submit')">
    <UFormField label="Full name" name="fullName" required><UInput v-model="state.fullName" class="w-full" autocomplete="off" /></UFormField>
    <UFormField label="Job title" name="jobTitle" hint="Optional"><UInput v-model="state.jobTitle" class="w-full" placeholder="e.g. Senior cashier" /></UFormField>
    <UFormField label="Email" name="email" required help="Used to sign in."><UInput v-model="state.email" type="email" class="w-full" autocomplete="off" /></UFormField>
    <UFormField label="Phone" name="phone" hint="Optional"><UInput v-model="state.phone" type="tel" class="w-full" /></UFormField>
    <UFormField label="Roles" name="roleIds" required class="sm:col-span-2" help="Permissions from all selected roles are combined.">
      <USelectMenu v-model="state.roleIds" :items="roleItems" value-key="value" multiple class="w-full" placeholder="Select roles" />
    </UFormField>
    <UFormField v-if="canGrantAll" name="allBranches" class="sm:col-span-2">
      <USwitch v-model="state.allBranches" label="Access to all branches" description="Including branches opened in future." />
    </UFormField>
    <UFormField v-if="!state.allBranches" label="Branches" name="branchIds" required class="sm:col-span-2">
      <USelectMenu v-model="state.branchIds" :items="branchItems" value-key="value" multiple class="w-full" placeholder="Select branches" />
    </UFormField>
    <UFormField v-if="mode === 'create'" label="Temporary password" name="temporaryPassword" required class="sm:col-span-2" help="Share it privately. The employee must change it when they first sign in.">
      <div class="flex gap-2">
        <UInput v-model="state.temporaryPassword" class="flex-1 font-mono" autocomplete="new-password" />
        <UButton color="neutral" variant="outline" icon="i-lucide-dices" label="Generate" @click="generatePassword" />
      </div>
    </UFormField>
  </UForm>
</template>
