import type { Permission } from '@bunora/shared';

declare module '#app' {
  interface PageMeta {
    /** Page is reachable without signing in. */
    public?: boolean;
    /** At least one of these permissions is required. */
    permissions?: Permission[];
    platformAdmin?: boolean;
  }
}

export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSessionStore();
  if (!session.loaded) await session.fetchMe();
  const me = session.me;

  if (to.meta.public) {
    if (me && (to.path === '/login' || to.path === '/register')) return navigateTo(me.user.isPlatformAdmin ? '/platform' : '/');
    return;
  }
  if (!me) return navigateTo({ path: '/login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} });
  if (me.user.mustChangePassword && to.path !== '/change-password') return navigateTo('/change-password');

  if (me.user.isPlatformAdmin) {
    if (!to.meta.platformAdmin && to.path !== '/change-password' && to.path !== '/account') return navigateTo('/platform');
    return;
  }
  if (to.meta.platformAdmin) return navigateTo('/');

  const needed = to.meta.permissions;
  if (needed?.length && !session.canAny(...needed)) {
    if (to.path === '/') return navigateTo('/welcome');
    return navigateTo({ path: '/', query: { denied: '1' } });
  }
});
