<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui';
import { loginSchema } from '@bunora/shared';
import type { z } from 'zod';

definePageMeta({ layout: 'auth', public: true });
useHead({ title: 'Sign in · Bunora' });

const session = useSessionStore();
const route = useRoute();
const state = reactive({ email: '', password: '' });
const error = ref<string | null>(null);
const submitting = ref(false);

async function onSubmit(event: FormSubmitEvent<z.output<typeof loginSchema>>) {
  if (submitting.value) return;
  submitting.value = true;
  error.value = null;
  try {
    await session.login(event.data.email, event.data.password);
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') ? route.query.redirect : null;
    await navigateTo(session.me?.user.mustChangePassword ? '/change-password' : session.me?.user.isPlatformAdmin ? '/platform' : redirect ?? '/');
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="w-full max-w-[28rem]">
    <div class="bunora-card p-6 sm:p-9">
      <div class="mb-7">
        <span class="inline-grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary mb-5"><UIcon name="i-lucide-log-in" class="size-6" /></span>
        <h1 class="text-2xl sm:text-[1.7rem] font-semibold tracking-tight text-highlighted">Welcome back</h1>
        <p class="mt-1.5 text-sm text-muted">Sign in with your work email and password.</p>
      </div>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" class="mb-5" />

      <UForm :schema="loginSchema" :state="state" class="space-y-5" @submit="onSubmit">
        <UFormField label="Email" name="email" required>
          <UInput v-model="state.email" type="email" size="xl" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="you@business.co.ke" icon="i-lucide-mail" class="w-full" />
        </UFormField>
        <UFormField name="password" required>
          <template #label>Password</template>
          <template #hint>
            <UPopover :content="{ side: 'top' }">
              <button type="button" class="text-sm text-primary hover:underline">Forgot it?</button>
              <template #content>
                <p class="max-w-64 p-3 text-sm text-muted">Ask your business owner or a manager to reset it from the Employees page.</p>
              </template>
            </UPopover>
          </template>
          <PasswordInput v-model="state.password" size="xl" autocomplete="current-password" placeholder="Your password" />
        </UFormField>
        <UButton type="submit" block size="xl" :loading="submitting" label="Sign in" class="mt-1 justify-center" />
      </UForm>

      <div class="mt-7 pt-6 border-t border-default text-center text-sm text-muted">
        New to Bunora?
        <NuxtLink to="/register" class="font-medium text-primary hover:underline">Set up your business</NuxtLink>
      </div>
    </div>
  </div>
</template>
