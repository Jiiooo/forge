// Mode fullscreen + fokus (T10-1, D10/D11): state CSS saja; ukuran panel tersimpan tidak disentuh.
import { useCallback, useEffect, useRef, useState } from 'react'

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)

/** `escBlocked`: true bila ada menu atau alat gambar aktif (dialog dideteksi dari DOM). */
export function useFocusMode(escBlocked: boolean) {
  const [focus, setFocus] = useState(false)
  const focusRef = useRef(false)
  focusRef.current = focus
  const blockRef = useRef(escBlocked)
  blockRef.current = escBlocked

  const enter = useCallback(() => {
    setFocus(true)
    try { void document.documentElement.requestFullscreen?.()?.catch(() => undefined) } catch { /* tanpa Fullscreen API: fokus saja */ }
  }, [])
  const exit = useCallback(() => {
    setFocus(false)
    try { if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => undefined) } catch { /* abaikan */ }
  }, [])
  const toggle = useCallback(() => (focusRef.current ? exit() : enter()), [enter, exit])

  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement && focusRef.current) setFocus(false) }
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const f11 = e.key === 'F11'
      const shiftF = e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'f'
      if (f11 || shiftF) { e.preventDefault(); toggle(); return }
      if (e.key === 'Escape' && focusRef.current && !blockRef.current && !document.querySelector('[role="dialog"], [role="menu"]')) exit()
    }
    document.addEventListener('fullscreenchange', onFs)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('fullscreenchange', onFs); window.removeEventListener('keydown', onKey) }
  }, [toggle, exit])

  return { focus, enter, exit, toggle }
}
