<script setup lang="ts">
/**
 * Headline figure card: label, coloured icon badge, large value with an
 * optional real trend (vs the previous period), and a short note.
 */
const props = defineProps<{
  label: string;
  value: string;
  icon: string;
  /** Accent for the icon badge and halo. */
  accent?: 'azure' | 'violet' | 'cyan' | 'amber' | 'rose';
  /** Percentage change; null hides the chip (no fair comparison). */
  change?: number | null;
  /** Whether a rise is good (sales) or bad (low-stock items). */
  higherIsBetter?: boolean;
  note?: string;
  loading?: boolean;
}>();

const ACCENTS = {
  azure: { badge: 'from-sky-400 to-blue-600', halo: '#2f7cf6' },
  violet: { badge: 'from-violet-400 to-purple-600', halo: '#8b5cf6' },
  cyan: { badge: 'from-cyan-300 to-sky-500', halo: '#06b6d4' },
  amber: { badge: 'from-amber-300 to-orange-500', halo: '#f59e0b' },
  rose: { badge: 'from-rose-300 to-rose-500', halo: '#f43f5e' },
} as const;
const accent = computed(() => ACCENTS[props.accent ?? 'azure']);
const good = computed(() => props.change == null || props.change === 0 ? null : (props.change > 0) === (props.higherIsBetter ?? true));
const changeText = computed(() => (props.change == null ? '' : `${Math.abs(props.change) >= 1000 ? '999+' : Math.abs(props.change).toFixed(Math.abs(props.change) < 10 ? 1 : 0)}%`));
</script>

<template>
  <div class="bunora-card relative overflow-hidden p-5 sm:p-6 min-w-0">
    <div class="bunora-halo pointer-events-none absolute -right-10 -bottom-14 size-44 rounded-full" :style="{ '--halo': accent.halo }" aria-hidden="true" />
    <div class="relative flex items-start justify-between gap-3">
      <span class="text-sm text-muted truncate">{{ label }}</span>
      <span class="size-10 shrink-0 rounded-full bg-gradient-to-br text-white grid place-items-center shadow-sm" :class="accent.badge">
        <UIcon :name="icon" class="size-5" />
      </span>
    </div>
    <div class="relative mt-3 flex items-baseline gap-2 min-w-0">
      <USkeleton v-if="loading" class="h-8 w-32" />
      <template v-else>
        <span class="text-[1.75rem] leading-none font-semibold tracking-tight tabular text-highlighted truncate">{{ value }}</span>
        <span
          v-if="change != null"
          class="inline-flex items-center gap-0.5 text-xs font-semibold shrink-0"
          :class="good === null ? 'text-muted' : good ? 'text-success' : 'text-error'"
        >
          <UIcon :name="change > 0 ? 'i-lucide-trending-up' : change < 0 ? 'i-lucide-trending-down' : 'i-lucide-minus'" class="size-4" />
          {{ changeText }}
          <span class="sr-only">{{ change > 0 ? 'up' : 'down' }} on the previous period</span>
        </span>
      </template>
    </div>
    <p v-if="note" class="relative mt-3 text-sm text-muted truncate">{{ loading ? '\u00a0' : note }}</p>
  </div>
</template>
