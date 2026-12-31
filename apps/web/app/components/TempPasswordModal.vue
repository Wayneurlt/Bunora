<script setup lang="ts">
/** Sets a temporary password for someone; they are signed out and must change it at next sign-in. */
const props = defineProps<{ person: { id: string; fullName: string } | null; endpoint: (id: string) => string }>();
const emit = defineEmits<{ close: []; done: [] }>();

const api = useApi();
const toast = useToast();
const password = ref('');
const saving = ref(false);
watch(() => props.person, () => { password.value = ''; });

function generate() {
  const words = ['Simba', 'Tembo', 'Twiga', 'Duma', 'Kifaru', 'Nyati', 'Chui', 'Pundamilia'];
  const n = new Uint32Array(2);
  crypto.getRandomValues(n);
  password.value = `${words[n[0]! % words.length]}${1000 + (n[1]! % 9000)}`;
}
const valid = computed(() => password.value.length >= 8 && /[A-Za-z]/.test(password.value) && /\d/.test(password.value));

async function save() {
  const p = props.person;
  if (!p || !valid.value || saving.value) return;
  saving.value = true;
  try {
    await api(props.endpoint(p.id), { method: 'POST', body: { temporaryPassword: password.value } });
    toast.add({ title: 'Temporary password set', description: `${p.fullName} has been signed out and must choose a new password at next sign-in.`, color: 'success' });
    emit('done');
    emit('close');
  } catch (e) {
    toast.add({ title: 'Could not reset password', description: toApiError(e).message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal
    :open="!!person"
    title="Set a temporary password"
    :description="`For ${person?.fullName}. Share it with them privately; they must change it when they next sign in.`"
    @update:open="(v) => { if (!v) emit('close') }"
  >
    <template #body>
      <UFormField label="Temporary password" help="At least 8 characters with letters and numbers.">
        <div class="flex gap-2">
          <UInput v-model="password" class="flex-1 font-mono" autocomplete="new-password" />
          <UButton color="neutral" variant="outline" icon="i-lucide-dices" label="Generate" @click="generate" />
        </div>
      </UFormField>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="emit('close')" />
        <UButton :disabled="!valid" :loading="saving" label="Set password" @click="save" />
      </div>
    </template>
  </UModal>
</template>
