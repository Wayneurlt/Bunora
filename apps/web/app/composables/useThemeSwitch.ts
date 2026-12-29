/**
 * Switches between light and dark appearance with a soft fade of the whole
 * screen. Uses the View Transitions API; browsers without it, and people
 * who prefer reduced motion, get an instant switch.
 */
export function useThemeSwitch() {
  const colorMode = useColorMode();
  const isDark = computed(() => colorMode.value === 'dark');

  const apply = (mode: 'light' | 'dark') => {
    colorMode.preference = mode;
    // Apply the class now so the transition captures the new appearance.
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.classList.toggle('light', mode === 'light');
  };

  // The event argument is accepted so callers need not change; a fade has no origin point.
  const setMode = (mode: 'light' | 'dark', _event?: Event) => {
    if (colorMode.value === mode) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduceMotion) {
      apply(mode);
      return;
    }

    // Stop per-element colour transitions so the page fades as one piece.
    const root = document.documentElement;
    root.classList.add('theme-switching');
    const transition = document.startViewTransition(async () => {
      apply(mode);
      await nextTick();
    });
    transition.finished.finally(() => root.classList.remove('theme-switching'));
  };

  return { isDark, setMode };
}
