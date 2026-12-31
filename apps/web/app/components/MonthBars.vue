<script setup lang="ts">
/**
 * One series of counts by month as thin bars, with a hover/focus tooltip and an
 * optional table view. Values come straight from the API; nothing is estimated.
 */
const props = defineProps<{
  points: { key: string; label: string; title: string; value: number; detail?: string }[];
  /** Singular and plural unit for the tooltip, e.g. ['business', 'businesses']. */
  unit: [string, string];
  ariaLabel: string;
  table?: boolean;
  height?: number;
  /** Formats values (e.g. money) instead of a count with the unit word. */
  format?: (v: number, compact?: boolean) => string;
}>();

const height = computed(() => props.height ?? 220);
const max = computed(() => Math.max(...props.points.map((p) => p.value), 0));
/** A whole-number axis ceiling with 4 gridlines. */
const ticks = computed(() => {
  const m = max.value;
  if (m <= 0) return [0, 1, 2, 3, 4];
  const raw = m / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw)!);
  const whole = Number.isInteger(step) ? step : Math.ceil(step);
  return [0, 1, 2, 3, 4].map((i) => i * whole);
});
const top = computed(() => ticks.value[4]!);
const active = ref<number | null>(null);
const labelEvery = computed(() => Math.max(1, Math.ceil(props.points.length / 8)));
const word = (n: number) => (n === 1 ? props.unit[0] : props.unit[1]);
const show = (n: number) => (props.format ? props.format(n) : `${formatNumber(n)} ${word(n)}`);
const tick = (n: number) => (props.format ? props.format(n, true) : formatNumber(n));
</script>

<template>
  <table v-if="table" class="w-full text-sm">
    <thead class="text-xs text-muted text-left"><tr class="border-b border-default"><th class="font-medium py-2">Month</th><th class="font-medium py-2 text-right">{{ unit[1].charAt(0).toUpperCase() + unit[1].slice(1) }}</th><th v-if="points.some((p) => p.detail)" class="font-medium py-2 text-right">Detail</th></tr></thead>
    <tbody class="divide-y divide-default">
      <tr v-for="p in points" :key="p.key"><td class="py-1.5">{{ p.title }}</td><td class="py-1.5 text-right tabular text-highlighted">{{ format ? format(p.value) : formatNumber(p.value) }}</td><td v-if="points.some((x) => x.detail)" class="py-1.5 text-right text-muted">{{ p.detail }}</td></tr>
    </tbody>
  </table>
  <div v-else class="relative select-none" :style="{ height: `${height}px` }">
    <div class="absolute inset-0 bottom-7" :class="format ? 'left-14' : 'left-9'">
      <div v-for="(t, i) in ticks" :key="i" class="absolute left-0 right-0 border-t border-default" :class="i === 0 ? '' : 'border-dashed opacity-70'" :style="{ bottom: `${(t / top) * 100}%` }">
        <span class="absolute -translate-y-1/2 text-right text-xs text-muted tabular" :class="format ? '-left-14 w-12' : '-left-9 w-7'">{{ tick(t) }}</span>
      </div>
    </div>
    <div class="absolute inset-0 bottom-7 flex items-end gap-1 sm:gap-2" :class="format ? 'left-14' : 'left-9'" role="list" :aria-label="ariaLabel">
      <div
        v-for="(p, i) in points"
        :key="p.key"
        role="listitem"
        tabindex="0"
        class="relative flex-1 h-full flex items-end justify-center outline-none cursor-default focus-visible:ring-2 focus-visible:ring-primary/40 rounded"
        :aria-label="`${p.title}: ${show(p.value)}${p.detail ? `, ${p.detail}` : ''}`"
        @mouseenter="active = i"
        @mouseleave="active = null"
        @focus="active = i"
        @blur="active = null"
      >
        <div
          class="w-full max-w-6 rounded-t-[4px] bg-(--ui-chart-1) transition-opacity"
          :class="active === null || active === i ? 'opacity-100' : 'opacity-55'"
          :style="{ height: p.value > 0 ? `max(${(p.value / top) * 100}%, 4px)` : '0px' }"
        />
        <div
          v-if="active === i"
          class="absolute z-10 left-1/2 -translate-x-1/2 rounded-lg bg-default px-3 py-2 shadow-lg ring-1 ring-default whitespace-nowrap pointer-events-none"
          :style="{ bottom: `calc(${(p.value / top) * 100}% + 10px)` }"
        >
          <span class="flex items-center gap-1.5 text-xs text-muted"><span class="size-2 rounded-full bg-(--ui-chart-1)" />{{ p.title }}</span>
          <span class="block text-base font-semibold tabular text-highlighted">{{ show(p.value) }}</span>
          <span v-if="p.detail" class="block text-xs text-muted">{{ p.detail }}</span>
        </div>
      </div>
    </div>
    <div class="absolute right-0 bottom-0 h-6 flex gap-1 sm:gap-2" :class="format ? 'left-14' : 'left-9'">
      <span v-for="(p, i) in points" :key="p.key" class="flex-1 min-w-0 text-center text-xs text-muted whitespace-nowrap overflow-visible flex justify-center">{{ i % labelEvery === 0 ? p.label : '' }}</span>
    </div>
  </div>
</template>
