<script setup lang="ts">
/**
 * The Bunora splash screen. The browser first shows the static copy in
 * spa-loading-template.html; this component shows the same screen once the
 * app has started, holds it briefly, then fades it out over whatever page the
 * router chose (sign in, sign up or the dashboard). Once per browser tab.
 */
const KEY = 'bunora-splash-shown';
const MIN_MS = 1200;
const visible = ref(false);
const leaving = ref(false);

onMounted(async () => {
  let seen = false;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
  if (seen) return;
  visible.value = true;
  try { sessionStorage.setItem(KEY, '1'); } catch { /* private mode */ }
  const router = useRouter();
  await router.isReady();
  const elapsed = performance.now();
  if (elapsed < MIN_MS) await new Promise((r) => setTimeout(r, MIN_MS - elapsed));
  leaving.value = true;
  setTimeout(() => { visible.value = false; }, 450);
});
</script>

<template>
  <div v-if="visible" class="bunora-splash transition-opacity duration-[450ms] ease-out" :class="leaving ? 'opacity-0 pointer-events-none' : 'opacity-100'" role="status" aria-label="Loading Bunora">
    <div class="bunora-splash__inner">
      <svg class="bunora-splash__mark" width="88" height="88" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="18" fill="#ffffff" />
        <rect x="15" y="11" width="10" height="42" rx="5" fill="#1f63e0" />
        <rect x="15" y="25" width="34" height="28" rx="12" fill="#1f63e0" />
        <rect x="25" y="33.5" width="15" height="11" rx="4" fill="#f9a526" />
      </svg>
      <div class="bunora-splash__name">bunora</div>
      <div class="bunora-splash__tag">Retail · Wholesale · Stock · Books</div>
      <div class="bunora-splash__bar"><span /></div>
    </div>
  </div>
</template>

<style>
/* Continues the static splash seamlessly: no entrance animation the second time. */
.bunora-splash { position: fixed; inset: 0; z-index: 9999; display: grid; place-items: center; color: #fff;
  background: radial-gradient(120% 90% at 80% 0%, #2f7cf6 0%, #1f63e0 45%, #1a4fc0 100%); }
.bunora-splash__inner { display: flex; flex-direction: column; align-items: center; padding: 24px; }
.bunora-splash__mark { filter: drop-shadow(0 12px 30px rgb(10 30 90 / 0.35)); }
.bunora-splash__name { margin-top: 22px; font-size: 44px; font-weight: 800; letter-spacing: -0.045em; line-height: 1; }
.bunora-splash__tag { margin-top: 12px; font-size: 13px; letter-spacing: 0.06em; color: rgb(255 255 255 / 0.75); }
.bunora-splash__bar { margin-top: 34px; width: 120px; height: 4px; border-radius: 999px; background: rgb(255 255 255 / 0.2); overflow: hidden; }
.bunora-splash__bar span { display: block; width: 40%; height: 100%; border-radius: inherit; background: #f9a526; animation: bunora-slide 1.1s ease-in-out infinite; }
@keyframes bunora-slide { from { transform: translateX(-110%); } to { transform: translateX(260%); } }
@media (prefers-reduced-motion: reduce) { .bunora-splash__bar span { animation: none; } }
</style>
