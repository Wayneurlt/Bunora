<script setup lang="ts">
import type { CommandPaletteItem, DropdownMenuItem } from '@nuxt/ui';

const session = useSessionStore();
const colorMode = useColorMode();
const router = useRouter();
const { modules, active, searchGroups, firstPage } = useNavigation();

const me = computed(() => session.me!);
const business = computed(() => me.value.business);
const logoUrl = computed(() => (business.value?.hasLogo ? `/api/business/logo?v=${session.logoVersion}` : undefined));
const isDark = computed(() => colorMode.value === 'dark');
const setMode = (mode: 'light' | 'dark') => { colorMode.preference = mode; };

const greeting = computed(() => {
  const h = Number(new Intl.DateTimeFormat('en-KE', { hour: 'numeric', hourCycle: 'h23', timeZone: business.value?.timezone ?? 'Africa/Nairobi' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
});

const tabs = computed(() => active.value?.module.pages ?? []);
const activeTab = computed(() => active.value?.page.to);

const branchItems = computed<DropdownMenuItem[]>(() => {
  const m = me.value;
  if (!m.business) return [];
  const list = [
    ...(m.user.allBranches || m.branches.length > 1 ? [{ id: null as string | null, label: m.user.allBranches ? 'All branches' : 'All my branches', icon: 'i-lucide-layers' }] : []),
    ...m.branches.map((b) => ({ id: b.id as string | null, label: b.name, icon: b.isHeadOffice ? 'i-lucide-building-2' : 'i-lucide-store' })),
  ];
  if (list.length < 2) return [];
  return [
    { type: 'label' as const, label: 'Branch' },
    ...list.map((b) => ({ type: 'checkbox' as const, label: b.label, icon: b.icon, checked: session.branchId === b.id, onSelect: (e: Event) => { e.preventDefault(); session.setBranch(b.id); } })),
  ];
});
const userMenu = computed<DropdownMenuItem[][]>(() => [
  [{ type: 'label', label: me.value.user.fullName, description: me.value.user.email, avatar: { text: initials(me.value.user.fullName) } }],
  ...(branchItems.value.length ? [branchItems.value] : []),
  [
    { label: 'Search', icon: 'i-lucide-search', kbds: ['meta', 'k'], onSelect: () => { searchOpen.value = true; } },
    { label: 'My account', icon: 'i-lucide-circle-user', to: '/account' },
    { label: isDark.value ? 'Light appearance' : 'Dark appearance', icon: isDark.value ? 'i-lucide-sun' : 'i-lucide-moon', onSelect: () => setMode(isDark.value ? 'light' : 'dark') },
  ],
  [{ label: 'Sign out', icon: 'i-lucide-log-out', color: 'error' as const, onSelect: () => session.logout() }],
]);

// ---- Command palette ----
const searchOpen = ref(false);
defineShortcuts({ meta_k: () => { searchOpen.value = true; } });
function onSearchSelect(item: CommandPaletteItem) {
  searchOpen.value = false;
  if (item.to) router.push(item.to);
}

// ---- Notifications (bell) ----
interface Notifications {
  unread: number;
  items: { id: string; title: string; body: string | null; link: string | null; severity: string; readAt: string | null; createdAt: string }[];
  approvals: { pending: number; items: { id: string; type: string; entityType: string; entityId: string; summary: string; amount: string | null; requestedAt: string }[] };
}
const { data: notes, refresh: refreshNotes } = useAsyncData('notifications', () => useApi()<Notifications>('/notifications'), { server: false });
const bellCount = computed(() => (notes.value?.unread ?? 0) + (notes.value?.approvals.pending ?? 0));
const route = useRoute();
watch(() => route.fullPath, () => refreshNotes());
const approvalLink = (a: { entityType: string; entityId: string }) => (a.entityType === 'StockAdjustment' ? `/inventory/adjustments/${a.entityId}` : '/');
async function markAllRead() {
  await useApi()('/notifications/read-all', { method: 'PUT' });
  await refreshNotes();
}

// ---- Sidebar width (remembered on this device) ----
const expanded = ref(false);
onMounted(() => { expanded.value = localStorage.getItem('bunora:sidebar') === 'expanded'; });
watch(expanded, (v) => localStorage.setItem('bunora:sidebar', v ? 'expanded' : 'collapsed'));

// ---- Mobile navigation ----
const mobileOpen = ref(false);
watch(() => route.fullPath, () => { mobileOpen.value = false; });
</script>

<template>
  <div class="min-h-dvh w-full p-3 sm:p-4 lg:px-5 lg:py-4 flex flex-col gap-4">
    <!-- Top bar: one white bar with the logo, section tabs, settings, notifications and the user -->
    <header class="flex items-center gap-2 sm:gap-3 h-[4.5rem] pl-3 pr-3 min-w-0 rounded-full bg-default shadow-[0_1px_3px_rgb(16_24_40/0.05)]">
      <UButton class="lg:hidden" icon="i-lucide-menu" color="neutral" variant="ghost" size="lg" aria-label="Open menu" @click="mobileOpen = true" />

      <NuxtLink to="/" class="flex items-center gap-2.5 shrink-0 pr-2 sm:pr-4" aria-label="Home">
        <UAvatar v-if="logoUrl" :src="logoUrl" :alt="business?.name" size="lg" class="rounded-full ring-1 ring-default" />
        <BrandMark v-else :size="40" class="[&_svg]:rounded-full" />
        <span class="hidden sm:block max-w-44 truncate text-base font-semibold text-highlighted">{{ business?.name ?? 'Bunora' }}</span>
      </NuxtLink>

      <nav v-if="tabs.length" aria-label="Section" class="hidden md:flex self-stretch items-stretch gap-2 min-w-0 pt-2.5 pl-6">
        <template v-for="t in tabs" :key="t.to">
          <span v-if="t.to === activeTab" class="bunora-tab-active flex items-center gap-3 pl-7 pr-4 pb-2.5 text-sm font-semibold text-highlighted whitespace-nowrap" aria-current="page">
            {{ t.label }}
            <NuxtLink v-if="t.to !== '/'" to="/" class="size-7 grid place-items-center rounded-full text-highlighted hover:bg-default/70" :aria-label="`Close ${t.label} and return to the dashboard`">
              <UIcon name="i-lucide-x" class="size-[1.1rem]" />
            </NuxtLink>
            <span v-else class="w-3" />
          </span>
          <NuxtLink v-else :to="t.to" class="flex items-center px-6 pb-2.5 text-sm text-muted hover:text-highlighted whitespace-nowrap transition-colors">
            {{ t.label }}
          </NuxtLink>
        </template>
      </nav>

      <div class="flex-1" />

      <div class="flex items-center gap-2 shrink-0">
        <UButton v-if="session.can('settings.view')" to="/settings" icon="i-lucide-settings" color="neutral" variant="ghost" class="hidden sm:flex size-11 justify-center rounded-full bg-elevated/70 hover:bg-elevated" aria-label="Settings" />

        <UPopover v-if="business" :content="{ align: 'end', sideOffset: 8 }" :ui="{ content: 'w-[22rem] rounded-xl p-0 overflow-hidden' }">
          <UChip :show="bellCount > 0" color="error" size="lg" inset>
            <UButton icon="i-lucide-bell" color="neutral" variant="ghost" class="size-11 justify-center rounded-full bg-elevated/70 hover:bg-elevated" :aria-label="`Notifications${bellCount ? `, ${bellCount} new` : ''}`" />
          </UChip>
          <template #content>
            <div class="flex items-center justify-between px-5 pt-4 pb-3">
              <span class="text-sm font-semibold text-highlighted">Notifications</span>
              <UButton v-if="notes?.unread" size="xs" variant="link" label="Mark all read" @click="markAllRead" />
            </div>
            <div class="max-h-96 overflow-y-auto px-2 pb-2">
              <template v-if="notes?.approvals.items.length">
                <p class="px-3 pt-1 pb-1.5 text-xs font-medium text-muted">Waiting for your approval ({{ notes.approvals.pending }})</p>
                <NuxtLink v-for="a in notes.approvals.items" :key="a.id" :to="approvalLink(a)" class="flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-elevated">
                  <span class="size-9 shrink-0 rounded-full bg-warning/10 grid place-items-center"><UIcon name="i-lucide-stamp" class="size-4 text-warning" /></span>
                  <span class="min-w-0 text-sm"><span class="block truncate text-highlighted">{{ a.summary }}</span><span class="text-xs text-muted">{{ timeAgo(a.requestedAt) }}</span></span>
                </NuxtLink>
              </template>
              <template v-if="notes?.items.length">
                <p class="px-3 pt-2 pb-1.5 text-xs font-medium text-muted">Recent</p>
                <component :is="n.link ? 'NuxtLink' : 'div'" v-for="n in notes.items" :key="n.id" :to="n.link ?? undefined" class="flex items-start gap-3 rounded-lg px-3 py-2.5" :class="n.link && 'hover:bg-elevated'">
                  <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="n.readAt ? 'bg-transparent' : 'bg-primary'" />
                  <span class="min-w-0 text-sm"><span class="block text-highlighted">{{ n.title }}</span><span v-if="n.body" class="block text-xs text-muted">{{ n.body }}</span><span class="text-xs text-dimmed">{{ timeAgo(n.createdAt) }}</span></span>
                </component>
              </template>
              <div v-if="!notes?.items.length && !notes?.approvals.items.length" class="px-3 py-8 text-center">
                <UIcon name="i-lucide-bell-off" class="size-6 text-dimmed" />
                <p class="mt-2 text-sm text-muted">You're all caught up.</p>
              </div>
            </div>
          </template>
        </UPopover>

        <UDropdownMenu :items="userMenu" :content="{ align: 'end', sideOffset: 8 }" :ui="{ content: 'min-w-60' }">
          <button type="button" class="flex items-center gap-3 h-14 rounded-full pl-1.5 pr-3 sm:pr-4 bg-elevated/70 hover:bg-elevated transition-colors focus-visible:outline-2 focus-visible:outline-primary" aria-label="Account menu">
            <UAvatar :text="initials(me.user.fullName)" size="lg" class="bg-primary/10 text-primary" />
            <span class="hidden sm:block text-left leading-tight">
              <span class="block text-xs text-muted">{{ greeting }}</span>
              <span class="block text-sm font-semibold text-highlighted max-w-36 truncate">{{ me.user.fullName }}</span>
            </span>
            <UIcon name="i-lucide-chevron-down" class="hidden sm:block size-4 text-muted" />
          </button>
        </UDropdownMenu>
      </div>
    </header>

    <div class="flex gap-4 flex-1 min-h-0">
      <!-- Sidebar: icon rail that expands to show labels and each module's pages -->
      <aside class="hidden lg:flex lg:sticky lg:top-5 lg:self-start lg:h-[calc(100dvh-7.5rem)] flex-col gap-4 shrink-0 transition-[width] duration-200" :class="expanded ? 'w-60' : 'w-14'" aria-label="Main">
        <div class="flex gap-1 bg-default p-1.5 shadow-[0_1px_3px_rgb(16_24_40/0.05)]" :class="expanded ? 'flex-row rounded-full' : 'flex-col items-center rounded-full'">
          <UTooltip :text="expanded ? 'Collapse sidebar' : 'Expand sidebar'" :content="{ side: 'right', sideOffset: 10 }">
            <button type="button" class="size-11 shrink-0 grid place-items-center rounded-full text-muted hover:text-highlighted hover:bg-elevated transition-colors" :aria-label="expanded ? 'Collapse sidebar' : 'Expand sidebar'" :aria-expanded="expanded" @click="expanded = !expanded">
              <UIcon :name="expanded ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'" class="size-5" />
            </button>
          </UTooltip>
          <div class="flex gap-1" :class="expanded ? 'ml-auto' : 'flex-col'" role="group" aria-label="Appearance">
            <button type="button" class="size-11 grid place-items-center rounded-full transition-colors" :class="!isDark ? 'bg-inverted text-inverted' : 'text-muted hover:text-highlighted'" aria-label="Light appearance" :aria-pressed="!isDark" @click="setMode('light')"><UIcon name="i-lucide-sun" class="size-5" /></button>
            <button type="button" class="size-11 grid place-items-center rounded-full transition-colors" :class="isDark ? 'bg-inverted text-inverted' : 'text-muted hover:text-highlighted'" aria-label="Dark appearance" :aria-pressed="isDark" @click="setMode('dark')"><UIcon name="i-lucide-moon" class="size-5" /></button>
          </div>
        </div>

        <!-- Collapsed: icons only -->
        <nav v-if="!expanded" class="flex flex-col items-center gap-2 rounded-full bg-default p-1.5 shadow-[0_1px_3px_rgb(16_24_40/0.05)]">
          <UTooltip v-for="m in modules" :key="m.key" :text="m.label" :content="{ side: 'right', sideOffset: 10 }">
            <NuxtLink
              :to="firstPage(m)"
              class="size-11 grid place-items-center rounded-full transition-colors"
              :class="active?.module.key === m.key ? 'bg-primary text-white shadow-sm shadow-primary/30' : 'text-muted hover:text-highlighted hover:bg-elevated'"
              :aria-label="m.label"
              :aria-current="active?.module.key === m.key ? 'page' : undefined"
            >
              <UIcon :name="m.icon" class="size-5" />
            </NuxtLink>
          </UTooltip>
        </nav>

        <!-- Expanded: labels, with the active module's pages beneath it -->
        <nav v-else class="flex flex-col gap-1 rounded-3xl bg-default p-2 shadow-[0_1px_3px_rgb(16_24_40/0.05)] overflow-y-auto">
          <div v-for="m in modules" :key="m.key">
            <NuxtLink
              :to="firstPage(m)"
              class="flex items-center gap-3 h-11 pl-1 pr-3 rounded-full text-sm transition-colors"
              :class="active?.module.key === m.key ? 'bg-primary text-white font-semibold shadow-sm shadow-primary/30' : 'text-default hover:bg-elevated'"
              :aria-current="active?.module.key === m.key && m.pages.length === 1 ? 'page' : undefined"
            >
              <span class="size-9 grid place-items-center shrink-0"><UIcon :name="m.icon" class="size-5" /></span>
              <span class="truncate">{{ m.label }}</span>
            </NuxtLink>
            <div v-if="active?.module.key === m.key && m.pages.length > 1" class="mt-1 mb-2 ml-6 pl-3 border-l border-default flex flex-col gap-0.5">
              <NuxtLink
                v-for="p in m.pages" :key="p.to" :to="p.to"
                class="flex items-center gap-2.5 h-9 px-3 rounded-full text-sm transition-colors"
                :class="p.to === activeTab ? 'bg-elevated text-highlighted font-medium' : 'text-muted hover:text-highlighted'"
                :aria-current="p.to === activeTab ? 'page' : undefined"
              >
                <UIcon :name="p.icon" class="size-4 shrink-0" /><span class="truncate">{{ p.label }}</span>
              </NuxtLink>
            </div>
          </div>
        </nav>

        <div class="flex-1" />

        <div class="flex gap-2 bg-default p-1.5 shadow-[0_1px_3px_rgb(16_24_40/0.05)] rounded-full" :class="expanded ? 'flex-row items-center' : 'flex-col items-center'">
          <UTooltip text="My account" :content="{ side: 'right', sideOffset: 10 }" :disabled="expanded">
            <NuxtLink to="/account" class="h-11 flex items-center gap-3 rounded-full text-muted hover:text-highlighted hover:bg-elevated" :class="expanded ? 'flex-1 pl-1 pr-3' : 'w-11 justify-center'" aria-label="My account">
              <span class="size-9 grid place-items-center shrink-0"><UIcon name="i-lucide-circle-user" class="size-5" /></span>
              <span v-if="expanded" class="text-sm truncate">My account</span>
            </NuxtLink>
          </UTooltip>
          <UTooltip text="Sign out" :content="{ side: 'right', sideOffset: 10 }">
            <button type="button" class="size-11 shrink-0 grid place-items-center rounded-full text-muted hover:text-error hover:bg-elevated" aria-label="Sign out" @click="session.logout()"><UIcon name="i-lucide-log-out" class="size-5" /></button>
          </UTooltip>
        </div>
      </aside>

      <main class="flex-1 min-w-0 pb-6">
        <slot />
      </main>
    </div>

    <!-- Mobile menu -->
    <USlideover v-model:open="mobileOpen" side="left" title="Menu" :ui="{ content: 'max-w-xs' }">
      <template #body>
        <div class="space-y-5">
          <BranchSwitcher v-if="business" />
          <div v-for="m in modules" :key="m.key">
            <p class="px-2 pb-1 text-xs font-medium text-muted">{{ m.label }}</p>
            <NuxtLink v-for="p in m.pages" :key="p.to" :to="p.to" class="flex items-center gap-3 rounded-lg px-2 py-2 text-sm" :class="activeTab === p.to ? 'bg-primary/10 text-primary font-medium' : 'text-default hover:bg-elevated'">
              <UIcon :name="p.icon" class="size-4" />{{ p.label }}
            </NuxtLink>
          </div>
          <div class="flex gap-2">
            <UButton :color="isDark ? 'neutral' : 'primary'" :variant="isDark ? 'ghost' : 'soft'" icon="i-lucide-sun" label="Light" @click="setMode('light')" />
            <UButton :color="isDark ? 'primary' : 'neutral'" :variant="isDark ? 'soft' : 'ghost'" icon="i-lucide-moon" label="Dark" @click="setMode('dark')" />
          </div>
        </div>
      </template>
    </USlideover>

    <!-- Command palette -->
    <UModal v-model:open="searchOpen" :ui="{ content: 'max-w-xl' }" title="Search" description="Jump to a page">
      <template #content>
        <UCommandPalette :groups="searchGroups" placeholder="Search pages and actions…" class="h-96" @update:model-value="onSearchSelect" @update:open="(v: boolean) => (searchOpen = v)" />
      </template>
    </UModal>
  </div>
</template>
