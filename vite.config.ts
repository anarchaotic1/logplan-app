import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // registered by hand in src/main.tsx, and only in the browser: the Android app bundles its files
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Log/Plan', short_name: 'Log/Plan', description: 'Daily planning and tracking: blocks, to-dos, meals, habits and sleep. Local-first.',
        theme_color: '#040A18', background_color: '#040A18', display: 'standalone', orientation: 'any', start_url: '.', scope: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Without these two a new version waits until every tab of the site is closed, and a normal reload keeps showing the old one.
      // The plugin sets them itself only when it also injects the registration, which it does not here.
      // Offline, every address of the site answers with the app, except the two plain pages, which have addresses of their own.
      workbox: { skipWaiting: true, clientsClaim: true, globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], navigateFallbackDenylist: [/\/(privacy|terms)(\.html)?(\?|$)/] },
    }),
  ],
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'] },
});
