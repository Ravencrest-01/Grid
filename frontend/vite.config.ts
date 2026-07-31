import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The dev server proxies to the backend so the app always talks to same-origin
// /api and /ws. A deployed build points at VITE_API_URL / VITE_WS_URL instead.
//
// The target was hardcoded to a WSL IP (172.22.x.x), which breaks twice over:
// that address changes every time WSL restarts, and the backend normally runs on
// Windows at 127.0.0.1. Symptom is a dashboard of zeros with `ECONNREFUSED` in
// the Vite log while every endpoint answers 200 when called directly.
// Override with BACKEND_ORIGIN=http://<host>:<port> when the API lives elsewhere.
const BACKEND = process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:8000'
const BACKEND_WS = BACKEND.replace(/^http/, 'ws')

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
      '/api': { target: BACKEND, changeOrigin: true },
      // The health probe lives outside /api on the backend.
      '/health': { target: BACKEND, changeOrigin: true },
      '/ws': { target: BACKEND_WS, ws: true },
    },
  },
})
