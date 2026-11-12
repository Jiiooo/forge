// Alt+1..4 = pilih chart ke-N (T13A-2). Diabaikan saat fokus di input; hanya mengubah slot aktif per perangkat (tanpa PUT layout).
import { useEffect, useRef } from 'react'

export function useSlotHotkeys(slotIds: string[], activeId: string | null, select: (id: string) => void) {
  const ref = useRef({ slotIds, activeId, select })
  ref.current = { slotIds, activeId, select }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      const m = /^Digit([1-4])$/.exec(e.code)
      if (!e.altKey || e.ctrlKey || e.metaKey || !m) return
      const id = ref.current.slotIds[Number(m[1]) - 1]
      if (id) { e.preventDefault(); if (id !== ref.current.activeId) ref.current.select(id) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
