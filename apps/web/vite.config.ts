import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icon.svg',
        'apple-touch-icon.png',
        'brand/logo-mark.png',
        'brand/logo-wordmark-light.png',
        'brand/logo-wordmark-dark.png',
        'brand/logo-wordmark-teal.png',
        'brand/icon-dark-512.png',
        'brand/icon-teal-512.png',
      ],
      manifest: {
        name: 'PharmaSwitch — نظام إدارة الصيدلية الذكي',
        short_name: 'PharmaSwitch',
        description: 'نظام إدارة الصيدلية المستقلة في مصر - Mobile-First & Offline-First PWA',
        theme_color: '#0b1120',
        background_color: '#f4f6f8',
        display: 'standalone',
        orientation: 'portrait-primary',
        dir: 'rtl',
        lang: 'ar',
        start_url: '/',
        icons: [
          {
            src: '/apple-touch-icon.png',
            sizes: '180x180',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/brand/icon-dark-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/brand/icon-teal-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
