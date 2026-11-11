import { useEffect, useRef, type RefObject } from 'react'

export const LONG_PRESS_OPEN_MS = 550
export const LONG_PRESS_SLOP = 8

/** Tekan lama sentuh (D8): hanya pointerType 'touch', gerak < 8 px, batal bila ada jari kedua (pinch). Mengembalikan fungsi lepas. */
export function attachLongPress(node: HTMLElement, onLong: (x: number, y: number) => void, enabled: () => boolean = () => true,
                                ms = LONG_PRESS_OPEN_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  let start: { x: number; y: number; id: number } | null = null
  const cancel = () => { if (timer) clearTimeout(timer); timer = null; start = null }
  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return
    if (start) { cancel(); return }                 // jari kedua
    if (!enabled()) return
    start = { x: e.clientX, y: e.clientY, id: e.pointerId }
    timer = setTimeout(() => { const s = start; cancel(); if (s) onLong(s.x, s.y) }, ms)
  }
  const move = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= LONG_PRESS_SLOP) cancel()
  }
  node.addEventListener('pointerdown', down, true)
  node.addEventListener('pointermove', move, true)
  node.addEventListener('pointerup', cancel, true)
  node.addEventListener('pointercancel', cancel, true)
  return () => {
    cancel()
    node.removeEventListener('pointerdown', down, true)
    node.removeEventListener('pointermove', move, true)
    node.removeEventListener('pointerup', cancel, true)
    node.removeEventListener('pointercancel', cancel, true)
  }
}

export function useLongPress(ref: RefObject<HTMLElement | null>, onLong: (x: number, y: number) => void, enabled = true) {
  const cb = useRef(onLong); cb.current = onLong
  const en = useRef(enabled); en.current = enabled
  useEffect(() => {
    const n = ref.current
    return n ? attachLongPress(n, (x, y) => cb.current(x, y), () => en.current) : undefined
  }, [ref])
}
