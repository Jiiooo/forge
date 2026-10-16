import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Port 5173 di 127.0.0.1 harus sama dengan daftar izin Origin backend (TRADEDESK_ALLOWED_ORIGINS).
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: { environment: 'jsdom' },
})
