<script setup lang="ts">
const year = new Date().getFullYear();
const route = useRoute();

/** What Bunora does, shown over the photo on wide screens. Plain features, no invented figures. */
const features = [
  { icon: 'i-lucide-receipt-text', title: 'Sales and cash', text: 'Record each day’s sales and count the till against them.' },
  { icon: 'i-lucide-warehouse', title: 'Stock in every branch', text: 'Deliveries, adjustments and stock levels at each location.' },
  { icon: 'i-lucide-file-spreadsheet', title: 'Books that add up', text: 'Expenses, VAT records and an income statement from the same entries.' },
];
/** Sign-up is a longer form: a wider sheet, a shorter photo band on phones. */
const wide = computed(() => route.path === '/register');
</script>

<template>
  <div class="auth-screen relative min-h-dvh flex flex-col bg-default lg:block lg:bg-neutral-950">
    <!-- The photo: a band on phones, the whole screen on wide screens. -->
    <div
      class="relative shrink-0 overflow-hidden lg:fixed lg:inset-0 lg:h-auto lg:max-h-none"
      :class="wide ? 'h-[24dvh] min-h-44 max-h-60' : 'h-[36dvh] min-h-60 max-h-80'"
    >
      <picture>
        <source media="(min-width: 1024px)" srcset="/images/auth-shop-1920.webp" type="image/webp" />
        <img
          src="/images/auth-shop-900.webp"
          alt="A shopkeeper stocking the shelves of a small shop in Kenya"
          class="absolute inset-0 size-full object-cover object-[50%_30%] lg:object-center"
          fetchpriority="high"
        />
      </picture>
      <div class="absolute inset-0 bg-gradient-to-b from-black/55 via-black/15 to-black/70 lg:bg-gradient-to-r lg:from-black/85 lg:via-black/55 lg:to-black/25" aria-hidden="true" />

      <!-- Phones: logo and tagline on the photo band. -->
      <div class="lg:hidden absolute inset-0 flex flex-col justify-between px-5 sm:px-8 pt-[max(1.25rem,env(safe-area-inset-top))] pb-11 text-white">
        <NuxtLink to="/login" aria-label="Bunora home" class="w-fit"><BrandMark :size="34" wordmark inverted /></NuxtLink>
        <p v-if="!wide" class="max-w-xs text-[1.35rem] font-semibold leading-snug tracking-tight [text-shadow:0_1px_12px_rgb(0_0_0/0.4)]">Your shop, stock and books in one place.</p>
      </div>
    </div>

    <div
      class="relative flex-1 flex flex-col lg:min-h-dvh lg:flex-row lg:items-center lg:gap-12 lg:px-12 lg:py-10 xl:px-16"
      :class="wide ? 'lg:justify-center xl:justify-between' : 'lg:justify-between'"
    >
      <!-- Wide screens: the story over the photo. -->
      <aside class="hidden self-stretch flex-col justify-between max-w-md text-white" :class="wide ? 'xl:flex' : 'lg:flex'">
        <NuxtLink to="/login" aria-label="Bunora home" class="w-fit"><BrandMark :size="40" wordmark inverted /></NuxtLink>
        <div class="py-10">
          <h2 class="text-4xl xl:text-[2.75rem] font-semibold tracking-tight leading-[1.1]">Your shop, stock and books in one place.</h2>
          <p class="mt-4 text-white/80 text-base leading-relaxed">Retail, wholesale and stock management built for Kenyan businesses.</p>
          <ul class="mt-9 space-y-5">
            <li v-for="f in features" :key="f.title" class="flex gap-4">
              <span class="size-11 shrink-0 rounded-2xl bg-white/15 backdrop-blur-sm ring-1 ring-white/20 grid place-items-center"><UIcon :name="f.icon" class="size-5" /></span>
              <span>
                <span class="block font-semibold">{{ f.title }}</span>
                <span class="block text-sm text-white/75 leading-relaxed">{{ f.text }}</span>
              </span>
            </li>
          </ul>
        </div>
        <p class="text-xs text-white/60">
          © {{ year }} Bunora ·
          Photo: <a href="https://commons.wikimedia.org/wiki/File:Shop_Keeper.jpg" target="_blank" rel="noopener" class="underline hover:text-white">Isaiah Maghanga</a>,
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener" class="underline hover:text-white">CC BY-SA 4.0</a>
        </p>
      </aside>

      <!-- The form: a sheet over the photo on phones, a frosted card on wide screens. -->
      <main
        class="auth-sheet relative flex-1 -mt-7 lg:flex-none lg:mt-0 rounded-t-[1.75rem] lg:rounded-[1.75rem] px-5 pt-7 sm:px-8 sm:pt-9 lg:p-10 w-full flex flex-col"
        :class="wide ? 'lg:max-w-[46rem]' : 'lg:max-w-[30rem]'"
      >
        <div class="flex-1 flex justify-center">
          <slot />
        </div>
        <footer class="lg:hidden mt-10 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-xs text-dimmed leading-relaxed">
          © {{ year }} Bunora · Built for Kenyan businesses<br />
          Photo: <a href="https://commons.wikimedia.org/wiki/File:Shop_Keeper.jpg" target="_blank" rel="noopener" class="underline">Isaiah Maghanga</a>,
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener" class="underline">CC BY-SA 4.0</a>
        </footer>
        <!-- Register on mid-size wide screens hides the story; keep the credit visible. -->
        <p v-if="wide" class="hidden lg:block xl:hidden mt-8 text-center text-xs text-dimmed">
          Photo: <a href="https://commons.wikimedia.org/wiki/File:Shop_Keeper.jpg" target="_blank" rel="noopener" class="underline">Isaiah Maghanga</a>,
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener" class="underline">CC BY-SA 4.0</a>
        </p>
      </main>
    </div>
  </div>
</template>

<style>
.auth-sheet {
  background: var(--ui-bg);
}
@media (min-width: 1024px) {
  .auth-sheet {
    background: color-mix(in oklab, var(--ui-bg) 90%, transparent);
    -webkit-backdrop-filter: blur(20px) saturate(1.2);
    backdrop-filter: blur(20px) saturate(1.2);
    box-shadow: 0 30px 80px -20px rgb(0 0 0 / 0.55), inset 0 0 0 1px rgb(255 255 255 / 0.12);
  }
}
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
