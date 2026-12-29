/**
 * Switches between light and dark appearance with a circular reveal that
 * grows from the control that was clicked. Uses the View Transitions API;
 * browsers without it, and people who prefer reduced motion, get an
 * instant switch.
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

  const setMode = (mode: 'light' | 'dark', event?: Event) => {
    if (colorMode.value === mode) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduceMotion) {
      apply(mode);
      return;
    }

    // Start from the click point, or from the clicked element's centre
    // (keyboard and menu selections have no pointer coordinates).
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    if (event instanceof MouseEvent && (event.clientX || event.clientY)) {
      x = event.clientX;
      y = event.clientY;
    } else if (event?.currentTarget instanceof Element) {
      const r = event.currentTarget.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    // Stop per-element colour transitions so the revealed page is already settled.
    const root = document.documentElement;
    root.classList.add('theme-switching');
    const transition = document.startViewTransition(async () => {
      apply(mode);
      await nextTick();
    });

    transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 550, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
    transition.finished.finally(() => root.classList.remove('theme-switching'));
  };

  return { isDark, setMode };
}
