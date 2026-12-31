import { defineConfig } from 'vite-plus';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      // a new version waits until the user taps «Обновить»; registered in main.tsx (appUpdate.ts)
      registerType: 'prompt',
      injectRegister: false,
      // catalog data (data/**) is NOT precached: catalogStore downloads it into IndexedDB
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Каталог IVAPER',
        short_name: 'Каталог',
        display: 'standalone',
        lang: 'ru',
        start_url: './',
        scope: './',
        theme_color: '#f1ebea',
        background_color: '#fcf8f7',
        icons: [
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,mjs}'],
        globIgnores: ['data/**'],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
    }),
  ],
  build: { target: ['chrome80', 'safari15'] },
});
