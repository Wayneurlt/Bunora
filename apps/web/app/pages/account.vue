<script setup lang="ts">
useHead({ title: 'My account · Bunora' });

interface SessionRow { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastSeenAt: string; current: boolean }
const session = useSessionStore();
const toast = useToast();
const confirm = useConfirm();
const { data: sessions, refresh } = useAsyncData('my-sessions', () => useApi()<SessionRow[]>('/auth/sessions'), { default: () => [] });
const me = computed(() => session.me);

async function revoke(s: SessionRow) {
  const ok = await confirm({ title: 'Sign out this device?', description: `${describeUserAgent(s.userAgent)} will need to sign in again.`, confirmLabel: 'Sign out device', danger: true });
  if (!ok) return;
  try {
    await useApi()(`/auth/sessions/${s.id}`, { method: 'DELETE' });
    toast.add({ title: 'Device signed out', color: 'success' });
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not sign out device', description: toApiError(e).message, color: 'error' });
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="My account">
      </PageHeader>
    </template>
    <template #body>
      <div v-if="me" class="grid gap-5 xl:grid-cols-2 items-start">
        <SectionCard title="Profile" icon="i-lucide-circle-user" description="Ask a manager with employee access to change your name, roles or branches.">
          <div class="flex items-center gap-4">
            <UAvatar :text="initials(me.user.fullName)" size="2xl" />
            <dl class="grid gap-x-8 gap-y-2 sm:grid-cols-2 text-sm flex-1">
              <div><dt class="text-muted text-xs">Name</dt><dd class="font-medium">{{ me.user.fullName }}</dd></div>
              <div><dt class="text-muted text-xs">Email</dt><dd>{{ me.user.email }}</dd></div>
              <div><dt class="text-muted text-xs">Roles</dt><dd>{{ me.user.roles.map((r) => r.name).join(', ') || (me.user.isPlatformAdmin ? 'Platform administrator' : '—') }}</dd></div>
              <div><dt class="text-muted text-xs">Branches</dt><dd>{{ me.user.allBranches ? 'All branches' : me.branches.map((b) => b.name).join(', ') || '—' }}</dd></div>
            </dl>
          </div>
        </SectionCard>

        <SectionCard title="Password" icon="i-lucide-key-round" description="Changing your password signs you out on every other device.">
          <UButton to="/change-password" color="neutral" variant="outline" icon="i-lucide-key-round" label="Change password" />
        </SectionCard>

        <SectionCard class="xl:col-start-2 xl:row-start-1 xl:row-span-2" title="Signed-in devices" icon="i-lucide-monitor-smartphone" description="If you don't recognise a device, sign it out and change your password.">
          <ul class="divide-y divide-default -my-2">
            <li v-for="s in sessions" :key="s.id" class="flex items-center gap-3 py-3">
              <UIcon name="i-lucide-monitor" class="size-5 text-muted shrink-0" />
              <div class="flex-1 min-w-0 text-sm">
                <p class="font-medium flex items-center gap-2">{{ describeUserAgent(s.userAgent) }} <UBadge v-if="s.current" color="primary" variant="subtle" size="sm" label="This device" /></p>
                <p class="text-xs text-muted">{{ s.ip ?? 'unknown IP' }} · active {{ timeAgo(s.lastSeenAt) }} · signed in {{ formatDateTime(s.createdAt) }}</p>
              </div>
              <UButton v-if="!s.current" color="error" variant="ghost" size="sm" label="Sign out" @click="revoke(s)" />
            </li>
          </ul>
        </SectionCard>
      </div>
    </template>
  </AppPage>
</template>
