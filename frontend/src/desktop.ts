// Deteksi aplikasi desktop Tauri: Tauri menyuntikkan __TAURI_INTERNALS__ ke semua halaman (T14-0).
export const isDesktopApp = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
