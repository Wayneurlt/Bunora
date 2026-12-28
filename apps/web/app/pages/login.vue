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
  <div class="w-full max-w-[26rem]">
    <div class="bunora-card p-7 sm:p-9">
      <div class="space-y-1.5 mb-7">
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted">Sign in</h1>
        <p class="text-sm text-muted">Welcome back. Enter your work email and password.</p>
      </div>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" class="mb-5" />

      <UForm :schema="loginSchema" :state="state" class="space-y-4" @submit="onSubmit">
        <UFormField label="Email" name="email" required>
          <UInput v-model="state.email" type="email" size="lg" autocomplete="username" placeholder="you@business.co.ke" autofocus class="w-full" />
        </UFormField>
        <UFormField label="Password" name="password" required>
          <PasswordInput v-model="state.password" size="lg" autocomplete="current-password" placeholder="Your password" />
        </UFormField>
        <UButton type="submit" block size="lg" :loading="submitting" label="Sign in" class="mt-2" />
      </UForm>

      <UPopover :content="{ side: 'top' }">
        <button type="button" class="mt-4 w-full text-center text-sm text-muted hover:text-highlighted">Forgot your password?</button>
        <template #content>
          <p class="max-w-64 p-3 text-sm text-muted">Ask your business owner or a manager to reset it from the Employees page.</p>
        </template>
      </UPopover>
    </div>

    <p class="mt-6 text-center text-sm text-muted">
      New to Bunora?
      <NuxtLink to="/register" class="font-medium text-primary hover:underline">Set up your business</NuxtLink>
    </p>
  </div>
</template>
