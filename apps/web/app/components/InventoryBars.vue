<script setup lang="ts">
/**
 * Inventory statistics: one striped bar per month for the closing stock value,
 * with short markers for what came in and what went out that month. All three
 * share one axis. The hovered/focused month turns solid and shows a tooltip.
 */
export interface InventoryPoint { label: string; title: string; value: number; stockIn: number; stockOut: number }
const props = defineProps<{ points: InventoryPoint[]; format: (v: number, compact?: boolean) => string; valueLabel: string; height?: number }>();

const height = computed(() => props.height ?? 280);
const max = computed(() => Math.max(0, ...props.points.flatMap((p) => [p.value, p.stockIn, p.stockOut])));
const ticks = computed(() => {
  const m = max.value;
  if (m <= 0) return [0, 1, 2, 3, 4];
  const raw = m / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw)!;
  return [0, 1, 2, 3, 4].map((i) => i * step);
});
const top = computed(() => ticks.value[4]!);
const pct = (v: number) => `${(v / top.value) * 100}%`;
const active = ref<number | null>(null);
</script>

<template>
  <div class="relative select-none" :style="{ height: `${height}px` }">
    <div class="absolute inset-0 bottom-7 left-12">
      <div v-for="(t, i) in ticks" :key="i" class="absolute left-0 right-0 border-t border-dashed border-default" :style="{ bottom: pct(t) }">
        <span class="absolute -left-12 -translate-y-1/2 w-10 text-right text-xs text-muted tabular">{{ format(t, true) }}</span>
      </div>
    </div>

    <div class="absolute inset-0 bottom-7 left-12 flex items-end gap-1 sm:gap-2" role="list" :aria-label="`${valueLabel}, stock in and stock out by month`">
      <div
        v-for="(p, i) in points" :key="p.title"
        role="listitem" tabindex="0"
        class="relative flex-1 h-full flex items-end justify-center outline-none group"
        :aria-label="`${p.title}: ${valueLabel} ${format(p.value)}, stock in ${format(p.stockIn)}, stock out ${format(p.stockOut)}`"
        @mouseenter="active = i" @mouseleave="active = null" @focus="active = i" @blur="active = null"
      >
        <!-- Closing value bar -->
        <div
          class="w-full max-w-9 rounded-t-md text-(--ui-chart-1) transition-colors"
          :class="active === i ? 'bg-(--ui-chart-1)/90' : 'bunora-stripes opacity-60 group-hover:opacity-100'"
          :style="{ height: p.value > 0 ? `max(${pct(p.value)}, 3px)` : '2px', ...(p.value <= 0 ? { background: 'var(--ui-border)' } : {}) }"
        />
        <!-- In / out markers, nudged apart so they never sit on top of each other -->
        <span v-if="p.stockIn > 0" class="absolute left-1/2 -translate-x-[85%] w-3.5 h-[3px] rounded-full bg-(--ui-chart-2) ring-2 ring-(--ui-bg)" :style="{ bottom: pct(p.stockIn) }" />
        <span v-if="p.stockOut > 0" class="absolute left-1/2 -translate-x-[15%] w-3.5 h-[3px] rounded-full bg-(--ui-chart-3) ring-2 ring-(--ui-bg)" :style="{ bottom: pct(p.stockOut) }" />

        <div
          v-if="active === i"
          class="absolute z-10 bottom-full mb-2 left-1/2 -translate-x-1/2 min-w-40 rounded-xl bg-default shadow-lg ring-1 ring-default px-3 py-2.5 text-xs pointer-events-none"
          :style="{ bottom: `calc(${pct(Math.max(p.value, p.stockIn, p.stockOut))} + 8px)` }"
        >
          <p class="font-medium text-highlighted mb-1.5">{{ p.title }}</p>
          <p class="flex items-center justify-between gap-3"><span class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-(--ui-chart-1)" />{{ valueLabel }}</span><span class="tabular text-highlighted font-semibold">{{ format(p.value) }}</span></p>
          <p class="flex items-center justify-between gap-3 mt-1"><span class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-(--ui-chart-2)" />Stock in</span><span class="tabular text-highlighted">{{ format(p.stockIn) }}</span></p>
          <p class="flex items-center justify-between gap-3 mt-1"><span class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-(--ui-chart-3)" />Stock out</span><span class="tabular text-highlighted">{{ format(p.stockOut) }}</span></p>
        </div>
      </div>
    </div>

    <div class="absolute left-12 right-0 bottom-0 flex gap-1 sm:gap-2" aria-hidden="true">
      <span v-for="p in points" :key="p.title" class="flex-1 text-center text-xs text-muted truncate">{{ p.label }}</span>
    </div>
  </div>
</template>
