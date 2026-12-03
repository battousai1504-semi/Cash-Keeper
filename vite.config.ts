import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {cloudflare} from '@cloudflare/vite-plugin';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    cloudflare(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png'],
      manifest: {
        id: '/',
        name: 'CashKeeper',
        short_name: 'CashKeeper',
        description: 'Ghi thu chi bằng ảnh cho cả nhà.',
        lang: 'vi',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          {src: '/icons/app-192.png', sizes: '192x192', type: 'image/png'},
          {src: '/icons/app-512.png', sizes: '512x512', type: 'image/png'},
          {src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        globIgnores: ['ocr/**', 'push-sw.js'],
        // Push notifications (public/push-sw.js).
        importScripts: ['/push-sw.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({url}) => url.pathname.startsWith('/api/photos/'),
            handler: 'CacheFirst',
            options: {cacheName: 'photos', cacheableResponse: {statuses: [200]}, expiration: {maxEntries: 4000}},
          },
          {
            urlPattern: ({url}) => url.pathname.startsWith('/ocr/'),
            handler: 'CacheFirst',
            options: {cacheName: 'ocr', cacheableResponse: {statuses: [200]}},
          },
        ],
      },
    }),
  ],
  server: {host: true},
});
