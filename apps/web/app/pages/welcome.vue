<script setup lang="ts">
/** Landing page for employees without dashboard access. */
useHead({ title: 'Welcome · Bunora' });
const session = useSessionStore();
const { modules } = useNavigation();
const links = computed(() => modules.value.flatMap((m) => m.pages));
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Welcome"></PageHeader>
    </template>
    <template #body>
      <div class="max-w-2xl space-y-6">
        <div>
          <h1 class="text-xl font-semibold text-highlighted">Hello, {{ session.me?.user.fullName.split(' ')[0] }}</h1>
          <p class="text-sm text-muted">You're signed in to {{ session.me?.business?.name }} as {{ session.me?.user.roles.map((r) => r.name).join(', ') }}.</p>
        </div>
        <div v-if="links.length" class="grid sm:grid-cols-2 gap-3">
          <UButton v-for="l in links" :key="l.to" :to="l.to" :icon="l.icon" :label="l.label" color="neutral" variant="outline" size="lg" class="justify-start" />
        </div>
        <UEmpty v-else icon="i-lucide-door-open" title="Nothing to show yet" description="Your role does not include any of the modules available so far. Your manager can grant access from Employees." />
      </div>
    </template>
  </AppPage>
</template>
