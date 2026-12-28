import { fileURLToPath } from 'node:url';

const apiUrl = process.env.API_URL ?? 'http://localhost:3001';

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  // Bunora is an authenticated business application: render on the client and
  // talk to the API through the same origin (cookies stay first-party).
  ssr: false,
  modules: ['@nuxt/ui', '@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },
  app: {
    head: {
      title: 'Bunora',
      htmlAttrs: { lang: 'en-KE' },
      meta: [
        { name: 'description', content: 'Bunora — retail, wholesale, inventory and business management.' },
        { name: 'theme-color', content: '#1f63e0' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  alias: {
    '@bunora/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
  },
  routeRules: {
    '/api/**': { proxy: `${apiUrl}/api/**` },
  },
  icon: {
    // Keep the icon endpoint away from the /api proxy and bundle icons locally (works offline).
    localApiEndpoint: '/_nuxt_icon',
    serverBundle: 'local',
    clientBundle: { scan: true, sizeLimitKb: 512 },
  },
  ui: {
    theme: { colors: ['primary', 'secondary', 'success', 'info', 'warning', 'error', 'neutral'] },
  },
  typescript: { strict: true },
});
