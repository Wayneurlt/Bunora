<script setup lang="ts">
/** Counts by category as labelled horizontal bars, largest first. One series, so no legend. */
const props = defineProps<{ items: { label: string; count: number }[]; unit: [string, string] }>();
const max = computed(() => Math.max(...props.items.map((i) => i.count), 1));
const total = computed(() => props.items.reduce((s, i) => s + i.count, 0));
</script>

<template>
  <UEmpty v-if="!items.length" icon="i-lucide-chart-bar" title="Nothing to show yet" size="sm" />
  <ul v-else class="space-y-3">
    <li v-for="i in items" :key="i.label" class="group" :title="`${i.label}: ${i.count} ${i.count === 1 ? unit[0] : unit[1]}`">
      <div class="flex items-baseline justify-between gap-3 text-sm">
        <span class="truncate text-highlighted">{{ i.label }}</span>
        <span class="shrink-0 tabular text-muted"><span class="font-medium text-highlighted">{{ formatNumber(i.count) }}</span> · {{ total ? Math.round((i.count / total) * 100) : 0 }}%</span>
      </div>
      <div class="mt-1.5 h-2 rounded-full bg-elevated overflow-hidden">
        <div class="h-full rounded-full bg-(--ui-chart-1) group-hover:opacity-85" :style="{ width: `${(i.count / max) * 100}%` }" />
      </div>
    </li>
  </ul>
</template>
