import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The dev server proxies to the backend so the app always talks to same-origin
// /api and /ws. A deployed build points at VITE_API_URL / VITE_WS_URL instead.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  css: {
    modules: { localsConvention: 'camelCaseOnly' },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: 'http://172.22.62.9:8000', changeOrigin: true },
      // The health probe lives outside /api on the backend.
      '/health': { target: 'http://172.22.62.9:8000', changeOrigin: true },
      '/ws': { target: 'ws://172.22.62.9:8000', ws: true },
    },
  },
})
