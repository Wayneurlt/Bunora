<script setup lang="ts">
withDefaults(defineProps<{ size?: number; wordmark?: boolean; inverted?: boolean }>(), { size: 32, wordmark: false, inverted: false });
</script>

<template>
  <span class="inline-flex items-center gap-2.5 select-none">
    <svg :width="size" :height="size" viewBox="0 0 64 64" aria-hidden="true" class="shrink-0">
      <rect width="64" height="64" rx="16" :fill="inverted ? '#ffffff' : '#1f63e0'" />
      <path d="M20 16h15.5c6.4 0 10.5 3.6 10.5 8.6 0 3.3-1.8 5.8-4.6 7 3.7 1.1 6.1 4 6.1 7.9 0 5.6-4.6 8.5-11.6 8.5H20V16Z" :fill="inverted ? '#1f63e0' : '#ffffff'" />
      <path d="M27 22.5v7.6h7.3c2.6 0 4.1-1.4 4.1-3.8s-1.5-3.8-4.1-3.8H27Zm0 13.4v6.6h8.4c2.9 0 4.5-1.2 4.5-3.3s-1.6-3.3-4.5-3.3H27Z" :fill="inverted ? '#ffffff' : '#1f63e0'" />
      <circle cx="47" cy="47" r="5" fill="#f9a526" />
    </svg>
    <span v-if="wordmark" class="font-bold tracking-tight text-lg" :class="inverted ? 'text-white' : 'text-highlighted'">bunora</span>
    <span class="sr-only">Bunora</span>
  </span>
</template>
