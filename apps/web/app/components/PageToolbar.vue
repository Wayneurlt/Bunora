<script setup lang="ts">
/** Filters and secondary controls under a page title. */
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 px-1">
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <slot name="left" />
      <slot />
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <slot name="right" />
    </div>
  </div>
</template>
