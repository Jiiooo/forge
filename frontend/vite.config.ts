import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Dev: Vite di 127.0.0.1:5173 memproksi /api (REST + WebSocket) ke backend 127.0.0.1:8000.
// Produksi: backend menyajikan frontend/dist sendiri (satu origin).
export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: ['..'] },   // shared/*.json di luar folder frontend
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', ws: true, changeOrigin: false } },
  },
  test: { environment: 'jsdom' },
})
