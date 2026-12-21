import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: {
    target: ['es2021', 'safari15'],
    sourcemap: true,
  },
  plugins: [
    VitePWA({
      // 'prompt': a new version waits and is applied by src/platform/pwa.js only while the
      // app is hidden, so a child is never reloaded in the middle of a level.
      registerType: 'prompt',
      // The virtual register module must also be resolved by `vite dev`.
      // Without this, production builds work but development returns HTTP 500.
      devOptions: { enabled: true },
      // globPatterns already precaches public images; avoid duplicate entries
      // from VitePWA's default manifest-icon injection as well as includeAssets.
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: "Pip's Pocket Forts",
        short_name: 'Pocket Forts',
        lang: 'nl',
        dir: 'ltr',
        description: 'Pip’s Pocket Forts — een kleurrijk 3D-strategieavontuur voor kleine grote denkers. Speel offline op telefoon, tablet en computer.',
        start_url: './',
        scope: './',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        background_color: '#173f45',
        theme_color: '#173f45',
        prefer_related_applications: false,
        launch_handler: {
          client_mode: ['focus-existing', 'auto'],
        },
        categories: ['games', 'education', 'kids'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        screenshots: [
          {
            src: 'screenshots/gameplay-desktop.png',
            sizes: '1024x640',
            type: 'image/png',
            form_factor: 'wide',
            label: '3D-eilandgevecht met kronkelende paden en marcherende dieren',
          },
          {
            src: 'screenshots/menu-desktop.png',
            sizes: '1024x640',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Hoofdmenu met Pip de vos en een levend 3D-eiland',
          },
          {
            src: 'screenshots/gameplay-mobile.png',
            sizes: '528x1024',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Spelen in staande weergave met duimvriendelijke bediening',
          },
        ],
        shortcuts: [
          {
            name: 'Speel nu',
            short_name: 'Speel',
            description: 'Start direct op het huidige eiland',
            url: './?action=play',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Eilandenkaart',
            short_name: 'Kaart',
            description: 'Open de eilandenkaart en kies een eiland',
            url: './?action=map',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,txt}'],
        // iOS launch images and install-only screenshots are fetched at install time.
        globIgnores: ['**/node_modules/**/*', '**/splash/**', '**/screenshots/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // No skipWaiting/clientsClaim: the update is applied deliberately by
        // src/platform/pwa.js (see registerType above).
      },
    }),
  ],
});
