// Pendaftaran service worker (Tahap 5 T5-2): hanya konteks aman, bukan mode dev Vite.
export interface SwEnv {
  dev: boolean
  isSecureContext: boolean
  serviceWorker?: { register: (url: string) => Promise<unknown> }
  addLoad: (fn: () => void) => void
}

export function browserSwEnv(): SwEnv {
  return {
    dev: import.meta.env.DEV,
    isSecureContext: window.isSecureContext,
    serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    addLoad: (fn) => {
      if (document.readyState === 'complete') fn()
      else window.addEventListener('load', fn, { once: true })
    },
  }
}

/** Mengembalikan true bila pendaftaran dijadwalkan. */
export function registerSW(env: SwEnv = browserSwEnv()): boolean {
  if (env.dev || !env.isSecureContext || !env.serviceWorker) return false
  const sw = env.serviceWorker
  env.addLoad(() => { void sw.register('/sw.js').catch(() => {}) })
  return true
}
