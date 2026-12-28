import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: {
    target: ['es2021', 'safari15'],
    sourcemap: true,
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'three',
              test: (id) => /node_modules[\\/]three[\\/]/.test(id)
                && !/examples[\\/]jsm[\\/](postprocessing|shaders)[\\/]/.test(id),
            },
          ],
        },
      },
    },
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
        lang: 'en', // copy below is English, the fallback of the 16 runtime languages
        dir: 'ltr',
        description: 'Pip’s Pocket Forts: a colourful 3D strategy adventure for young thinkers. Plays offline on phone, tablet and computer.',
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
            label: '3D island battle with winding paths and marching animals',
          },
          {
            src: 'screenshots/menu-desktop.png',
            sizes: '1024x640',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Main menu with Pip the fox and a living 3D island',
          },
          {
            src: 'screenshots/gameplay-mobile.png',
            sizes: '528x1024',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Portrait play with thumb-friendly controls',
          },
        ],
        shortcuts: [
          {
            name: 'Play now',
            short_name: 'Play',
            description: 'Jump straight into the current island',
            url: './?action=play',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Island map',
            short_name: 'Map',
            description: 'Open the island map and pick an island',
            url: './?action=map',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webp,woff2,txt}'],
        // iOS launch images, install icons and store screenshots are only fetched at install time.
        globIgnores: ['**/node_modules/**/*', '**/splash/**', '**/icons/**', '**/screenshots/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // The first worker takes the page that brought it. Without this that page asks the network for whatever
        // it has not loaded yet, until it is opened again, and that fails for a child who is in the car by then.
        clientsClaim: true,
        // No skipWaiting: a new version waits, the update is applied deliberately by
        // src/platform/pwa.js (see registerType above).
      },
    }),
  ],
});
