<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui';
import { changePasswordSchema } from '@bunora/shared';
import type { z } from 'zod';

definePageMeta({ layout: 'auth' });
useHead({ title: 'Choose a new password · Bunora' });

const session = useSessionStore();
const api = useApi();
const toast = useToast();
const form = useTemplateRef('form');
const state = reactive({ currentPassword: '', newPassword: '' });
const submitting = ref(false);
const forced = computed(() => !!session.me?.user.mustChangePassword);

async function onSubmit(event: FormSubmitEvent<z.output<typeof changePasswordSchema>>) {
  if (submitting.value) return;
  submitting.value = true;
  try {
    await api('/auth/change-password', { method: 'POST', body: event.data });
    await session.fetchMe();
    toast.add({ title: 'Password changed', description: 'Your other devices have been signed out.', color: 'success', icon: 'i-lucide-check' });
    await navigateTo(session.me?.user.isPlatformAdmin ? '/platform' : '/');
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(form.value, err)) toast.add({ title: 'Could not change password', description: err.message, color: 'error' });
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="w-full max-w-sm space-y-8">
    <div class="space-y-2">
      <UBadge v-if="forced" color="warning" variant="subtle" icon="i-lucide-key-round" label="Action required" />
      <h1 class="text-2xl font-bold tracking-tight text-highlighted">Choose a new password</h1>
      <p class="text-sm text-muted">
        {{ forced ? 'You signed in with a temporary password. Set your own password to continue.' : 'Use at least 8 characters with letters and numbers.' }}
      </p>
    </div>
    <UForm ref="form" :schema="changePasswordSchema" :state="state" class="space-y-5" @submit="onSubmit">
      <UFormField label="Current password" name="currentPassword" required>
        <PasswordInput v-model="state.currentPassword" autocomplete="current-password" />
      </UFormField>
      <UFormField label="New password" name="newPassword" required help="At least 8 characters, with letters and numbers.">
        <PasswordInput v-model="state.newPassword" autocomplete="new-password" />
      </UFormField>
      <UButton type="submit" block size="lg" :loading="submitting" label="Save password" />
    </UForm>
    <UButton v-if="forced" block color="neutral" variant="ghost" label="Sign out instead" @click="session.logout()" />
    <UButton v-else block color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Back" to="/account" />
  </div>
</template>
