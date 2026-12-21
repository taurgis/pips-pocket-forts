// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function copyRootLicensePlugin() {
  let rootDir = process.cwd();
  return {
    name: 'copy-root-license',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
    },
    generateBundle() {
      const source = readFileSync(resolve(rootDir, 'LICENSE'));
      this.emitFile({
        type: 'asset',
        fileName: 'LICENSE',
        source,
      });
    },
  };
}

export default defineConfig({
  base: './',
  build: {
    target: ['es2021', 'safari15'],
    sourcemap: true,
  },
  plugins: [
    copyRootLicensePlugin(),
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
        description: 'A tiny, tactile 3D tactics adventure for big little thinkers. Play offline, anywhere.',
        start_url: './',
        scope: './',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        background_color: '#173f45',
        theme_color: '#173f45',
        categories: ['games', 'education', 'kids'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,txt}'],
        // iOS launch images are only fetched by Safari at install time.
        globIgnores: ['**/node_modules/**/*', '**/splash/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // No skipWaiting/clientsClaim: the update is applied deliberately by
        // src/platform/pwa.js (see registerType above).
      },
    }),
  ],
});
