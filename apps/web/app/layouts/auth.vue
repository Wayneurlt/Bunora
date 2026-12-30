<script setup lang="ts">
const year = new Date().getFullYear();
const route = useRoute();

/** What Bunora does, shown beside the form on wide screens. Plain features, no invented figures. */
const features = [
  { icon: 'i-lucide-receipt-text', title: 'Sales and cash', text: 'Record each day’s sales and count the till against them.' },
  { icon: 'i-lucide-warehouse', title: 'Stock in every branch', text: 'Deliveries, adjustments and stock levels at each location.' },
  { icon: 'i-lucide-file-spreadsheet', title: 'Books that add up', text: 'Expenses, VAT records and an income statement from the same entries.' },
];
const wide = computed(() => route.path === '/register');
</script>

<template>
  <div class="auth-screen min-h-dvh bunora-canvas lg:grid" :class="wide ? 'lg:grid-cols-[minmax(0,26rem)_1fr] xl:grid-cols-[minmax(0,30rem)_1fr]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'">
    <!-- Brand panel: wide screens only -->
    <aside class="hidden lg:flex relative overflow-hidden flex-col justify-between bg-primary text-white p-10 xl:p-14">
      <div class="absolute inset-0 bunora-weave" aria-hidden="true" />
      <div class="absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" aria-hidden="true" />
      <div class="absolute -left-32 bottom-0 size-80 rounded-full bg-secondary/25 blur-3xl" aria-hidden="true" />

      <NuxtLink to="/login" aria-label="Bunora home" class="relative w-fit"><BrandMark :size="40" wordmark inverted /></NuxtLink>

      <div class="relative max-w-md">
        <h2 class="text-3xl xl:text-4xl font-semibold tracking-tight leading-tight">Your shop, stock and books in one place.</h2>
        <p class="mt-4 text-white/80 text-base leading-relaxed">Retail, wholesale and stock management built for Kenyan businesses.</p>
        <ul class="mt-10 space-y-5">
          <li v-for="f in features" :key="f.title" class="flex gap-4">
            <span class="size-11 shrink-0 rounded-2xl bg-white/15 grid place-items-center"><UIcon :name="f.icon" class="size-5" /></span>
            <span>
              <span class="block font-semibold">{{ f.title }}</span>
              <span class="block text-sm text-white/75 leading-relaxed">{{ f.text }}</span>
            </span>
          </li>
        </ul>
      </div>

      <p class="relative text-xs text-white/60">© {{ year }} Bunora</p>
    </aside>

    <!-- Form side -->
    <div class="flex flex-col min-h-dvh">
      <header class="lg:hidden flex items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-2">
        <NuxtLink to="/login" aria-label="Bunora home"><BrandMark :size="34" wordmark /></NuxtLink>
      </header>
      <main class="flex-1 flex justify-center px-4 sm:px-6 pt-4 pb-8 sm:py-10 lg:items-center lg:px-10" :class="wide ? '' : 'sm:items-center'">
        <slot />
      </main>
      <footer class="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-xs text-dimmed lg:hidden">
        © {{ year }} Bunora · Built for Kenyan businesses
      </footer>
    </div>
  </div>
</template>

<style>
/* Phones zoom into inputs under 16px when focused; keep form text at 16px on small screens. */
@media (max-width: 639px) {
  .auth-screen input,
  .auth-screen select,
  .auth-screen textarea,
  .auth-screen button[role='combobox'] {
    font-size: 16px;
  }
}
</style>
