<script setup lang="ts">
/** Page frame inside the app shell: a heading area and a stack of floating cards. */
</script>

<template>
  <div class="flex flex-col gap-5 lg:gap-6 min-w-0">
    <slot name="header" />
    <div class="flex flex-col gap-5 lg:gap-6 min-w-0">
      <slot name="body" />
      <slot />
    </div>
  </div>
</template>
