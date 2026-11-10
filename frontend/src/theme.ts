// Penerapan tema: pilihan prefs.theme ('system'|'dark'|'light') → data-theme di <html> + meta theme-color.
import { useEffect, useState } from 'react'
import type { ThemePref } from './store'

export type ResolvedTheme = 'dark' | 'light'
export const THEME_COLOR: Record<ResolvedTheme, string> = { dark: '#131722', light: '#ffffff' }
const QUERY = '(prefers-color-scheme: light)'

export function systemTheme(): ResolvedTheme {
  return typeof window !== 'undefined' && window.matchMedia?.(QUERY).matches ? 'light' : 'dark'
}

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  return pref === 'system' ? systemTheme() : pref
}

export function applyTheme(resolved: ResolvedTheme): void {
  document.documentElement.setAttribute('data-theme', resolved)
  const meta = document.querySelector('meta[name="theme-color"]')
  meta?.setAttribute('content', THEME_COLOR[resolved])
}

/** Terapkan pilihan tema ke dokumen dan ikuti perubahan tema sistem saat pilihan = 'system'. */
export function useApplyTheme(pref: ThemePref): void {
  useEffect(() => {
    applyTheme(resolveTheme(pref))
    if (pref !== 'system' || !window.matchMedia) return
    const mq = window.matchMedia(QUERY)
    const on = () => applyTheme(resolveTheme('system'))
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [pref])
}

/** Tema yang sedang berlaku di <html> (mengikuti perubahan data-theme). */
export function useResolvedTheme(): ResolvedTheme {
  const read = (): ResolvedTheme => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark')
  const [t, setT] = useState<ResolvedTheme>(read)
  useEffect(() => {
    const mo = new MutationObserver(() => setT(read()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  return t
}
