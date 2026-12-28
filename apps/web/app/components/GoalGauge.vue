<script setup lang="ts">
/** Semicircular gauge made of radial ticks; filled ticks show progress towards a goal. */
const props = defineProps<{ percent: number | null; label: string }>();
const TICKS = 64;
const filled = computed(() => (props.percent == null ? 0 : Math.round((Math.min(props.percent, 100) / 100) * TICKS)));
const ticks = computed(() =>
  Array.from({ length: TICKS }, (_, i) => {
    const a = Math.PI - (i / (TICKS - 1)) * Math.PI; // left → right
    const r1 = 78;
    const r2 = 100;
    return { x1: 110 + r1 * Math.cos(a), y1: 110 - r1 * Math.sin(a), x2: 110 + r2 * Math.cos(a), y2: 110 - r2 * Math.sin(a), on: i < filled.value };
  }),
);
</script>

<template>
  <div class="relative mx-auto w-full max-w-72" role="img" :aria-label="percent == null ? `${label}: no goal set` : `${label}: ${percent.toFixed(1)} percent`">
    <svg viewBox="0 0 220 120" class="w-full overflow-visible">
      <line
        v-for="(t, i) in ticks"
        :key="i"
        :x1="t.x1" :y1="t.y1" :x2="t.x2" :y2="t.y2"
        stroke-width="2.4"
        stroke-linecap="round"
        :class="t.on ? 'stroke-(--ui-chart-1)' : 'stroke-(--ui-border)'"
      />
    </svg>
    <div class="absolute inset-x-0 bottom-0 text-center">
      <p class="text-4xl font-semibold tracking-tight tabular text-highlighted">{{ percent == null ? '—' : `${percent >= 1000 ? '999+' : percent.toFixed(1)}%` }}</p>
      <p class="text-sm text-muted">{{ label }}</p>
    </div>
  </div>
</template>
