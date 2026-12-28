<script setup lang="ts">
const year = new Date().getFullYear();
</script>

<template>
  <div class="min-h-dvh flex flex-col">
    <header class="w-full max-w-[1600px] mx-auto flex items-center justify-between px-5 sm:px-8 pt-6">
      <NuxtLink to="/login" aria-label="Bunora home"><BrandMark :size="36" wordmark /></NuxtLink>
    </header>
    <main class="flex-1 grid place-items-center px-4 sm:px-6 py-10">
      <slot />
    </main>
    <footer class="pb-6 text-center text-xs text-dimmed">
      Bunora · Retail, wholesale and stock management for Kenyan businesses · © {{ year }}
    </footer>
  </div>
</template>
