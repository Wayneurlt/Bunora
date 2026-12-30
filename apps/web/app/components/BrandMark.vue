<script setup lang="ts">
withDefaults(defineProps<{ size?: number; wordmark?: boolean; inverted?: boolean }>(), { size: 32, wordmark: false, inverted: false });
// Each instance needs its own gradient id: several marks can be on one page.
const gid = `bunora-g-${useId()}`;
</script>

<template>
  <span class="inline-flex items-center gap-2.5 select-none">
    <!-- A bold lowercase "b" whose bowl holds a box: Bunora keeps stock. -->
    <svg :width="size" :height="size" viewBox="0 0 64 64" aria-hidden="true" class="shrink-0">
      <defs>
        <linearGradient :id="gid" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#2f7cf6" />
          <stop offset="1" stop-color="#1a4fc0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" :fill="inverted ? '#ffffff' : `url(#${gid})`" />
      <rect x="15" y="11" width="10" height="42" rx="5" :fill="inverted ? '#1f63e0' : '#ffffff'" />
      <rect x="15" y="25" width="34" height="28" rx="12" :fill="inverted ? '#1f63e0' : '#ffffff'" />
      <rect x="25" y="33.5" width="15" height="11" rx="4" fill="#f9a526" />
    </svg>
    <span v-if="wordmark" class="font-extrabold tracking-[-0.04em] text-xl leading-none" :class="inverted ? 'text-white' : 'text-highlighted'">bunora</span>
    <span class="sr-only">Bunora</span>
  </span>
</template>
