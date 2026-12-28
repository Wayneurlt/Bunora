<script setup lang="ts">
/**
 * Bar chart of sales over time. Bars use a fine vertical hairline fill; the
 * hovered/focused bar turns solid and shows a tooltip. Values come straight
 * from the API — nothing is interpolated or invented.
 */
const props = defineProps<{
  points: { label: string; title: string; value: number; count: number }[];
  format: (v: number, compact?: boolean) => string;
  height?: number;
}>();

const height = computed(() => props.height ?? 260);
const max = computed(() => Math.max(...props.points.map((p) => p.value), 0));

/** A "nice" axis ceiling and 4 gridlines. */
const ticks = computed(() => {
  const m = max.value;
  if (m <= 0) return [0, 1, 2, 3, 4];
  const raw = m / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw)!;
  return [0, 1, 2, 3, 4].map((i) => i * step);
});
const top = computed(() => ticks.value[4]!);

const active = ref<number | null>(null);
const labelEvery = computed(() => Math.max(1, Math.ceil(props.points.length / 9)));
</script>

<template>
  <div class="relative select-none" :style="{ height: `${height}px` }">
    <!-- Grid + y-axis -->
    <div class="absolute inset-0 bottom-7 left-12">
      <div v-for="(t, i) in ticks" :key="i" class="absolute left-0 right-0 border-t border-dashed border-default" :style="{ bottom: `${(t / top) * 100}%` }">
        <span class="absolute -left-12 -translate-y-1/2 w-10 text-right text-xs text-muted tabular">{{ format(t, true) }}</span>
      </div>
    </div>

    <!-- Bars -->
    <div class="absolute inset-0 bottom-7 left-12 flex items-end gap-[3px] sm:gap-1.5" role="list" aria-label="Sales by period">
      <div
        v-for="(p, i) in points"
        :key="p.title"
        role="listitem"
        tabindex="0"
        class="relative flex-1 h-full flex items-end justify-center outline-none group cursor-default"
        :aria-label="`${p.title}: ${format(p.value)} from ${p.count} sales`"
        @mouseenter="active = i"
        @mouseleave="active = null"
        @focus="active = i"
        @blur="active = null"
      >
        <div
          class="w-full max-w-7 rounded-t-md transition-colors text-(--ui-chart-1)"
          :class="active === i ? 'bg-(--ui-chart-1)' : 'bunora-stripes opacity-70 group-hover:opacity-100'"
          :style="{ height: p.value > 0 ? `max(${(p.value / top) * 100}%, 4px)` : '2px', ...(p.value <= 0 ? { background: 'var(--ui-border)' } : {}) }"
        >
          <div v-if="p.value > 0" class="h-[3px] rounded-full bg-(--ui-chart-1)" />
        </div>

        <!-- Tooltip -->
        <div
          v-if="active === i"
          class="absolute z-10 -translate-x-1/2 left-1/2 rounded-lg bg-default px-3.5 py-2.5 shadow-lg ring-1 ring-default whitespace-nowrap pointer-events-none"
          :style="{ bottom: `calc(${(p.value / top) * 100}% + 10px)` }"
        >
          <span class="flex items-center gap-1.5 text-xs text-muted"><span class="size-2 rounded-full bg-(--ui-chart-1)" />{{ p.title }}</span>
          <span class="block text-lg font-semibold tabular text-highlighted">{{ format(p.value) }}</span>
          <span class="block text-xs text-muted">{{ p.count }} {{ p.count === 1 ? 'sale' : 'sales' }}</span>
        </div>
      </div>
    </div>

    <!-- X labels -->
    <div class="absolute left-12 right-0 bottom-0 h-6 flex gap-[3px] sm:gap-1.5">
      <span v-for="(p, i) in points" :key="p.title" class="flex-1 text-center text-xs text-muted truncate">{{ i % labelEvery === 0 ? p.label : '' }}</span>
    </div>
  </div>
</template>
