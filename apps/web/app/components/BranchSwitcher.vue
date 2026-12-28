<script setup lang="ts">
/** Branch filter in the page toolbar. Users limited to one branch see a static label. */
const session = useSessionStore();
const allBranches = '__all__';

const items = computed(() => [
  ...(session.me && (session.me.user.allBranches || session.me.branches.length > 1) ? [{ label: session.me.user.allBranches ? 'All branches' : 'All my branches', value: allBranches, icon: 'i-lucide-layers' }] : []),
  ...(session.me?.branches ?? []).map((b) => ({ label: b.name, value: b.id, icon: b.isHeadOffice ? 'i-lucide-building-2' : 'i-lucide-store' })),
]);

const model = computed({
  get: () => session.branchId ?? allBranches,
  set: (v: string) => session.setBranch(v === allBranches ? null : v),
});
</script>

<template>
  <USelect
    v-if="items.length > 1"
    v-model="model"
    :items="items"
    value-key="value"
    icon="i-lucide-map-pin"
    class="w-44 sm:w-52"
    aria-label="Branch"
  />
  <UBadge v-else-if="items.length === 1" color="neutral" variant="subtle" icon="i-lucide-map-pin" :label="items[0]!.label" size="lg" />
</template>
