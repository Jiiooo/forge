import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachLongPress } from './useLongPress'

const ev = (type: string, init: { x?: number; y?: number; id?: number; pt?: string } = {}) => {
  const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
  Object.assign(e, { clientX: init.x ?? 10, clientY: init.y ?? 10, pointerId: init.id ?? 1, pointerType: init.pt ?? 'touch' })
  return e
}

afterEach(() => vi.useRealTimers())

function setup(enabled = () => true) {
  vi.useFakeTimers()
  const node = document.createElement('div')
  const cb = vi.fn()
  const off = attachLongPress(node, cb, enabled)
  return { node, cb, off }
}

describe('attachLongPress (D8)', () => {
  it('menembak setelah 550 ms tanpa gerak', () => {
    const { node, cb } = setup()
    node.dispatchEvent(ev('pointerdown'))
    vi.advanceTimersByTime(549); expect(cb).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2); expect(cb).toHaveBeenCalledWith(10, 10)
  })
  it('batal bila jari bergerak >= 8 px (pan)', () => {
    const { node, cb } = setup()
    node.dispatchEvent(ev('pointerdown'))
    node.dispatchEvent(ev('pointermove', { x: 20 }))
    vi.advanceTimersByTime(1000); expect(cb).not.toHaveBeenCalled()
  })
  it('gerak kecil tidak membatalkan', () => {
    const { node, cb } = setup()
    node.dispatchEvent(ev('pointerdown'))
    node.dispatchEvent(ev('pointermove', { x: 13 }))
    vi.advanceTimersByTime(600); expect(cb).toHaveBeenCalledTimes(1)
  })
  it('batal bila jari diangkat atau ada jari kedua (pinch)', () => {
    const a = setup()
    a.node.dispatchEvent(ev('pointerdown')); a.node.dispatchEvent(ev('pointerup'))
    vi.advanceTimersByTime(1000); expect(a.cb).not.toHaveBeenCalled()
    const b = setup()
    b.node.dispatchEvent(ev('pointerdown')); b.node.dispatchEvent(ev('pointerdown', { id: 2 }))
    vi.advanceTimersByTime(1000); expect(b.cb).not.toHaveBeenCalled()
  })
  it('mouse diabaikan; alat gambar aktif (enabled=false) diabaikan', () => {
    const a = setup()
    a.node.dispatchEvent(ev('pointerdown', { pt: 'mouse' }))
    vi.advanceTimersByTime(1000); expect(a.cb).not.toHaveBeenCalled()
    const b = setup(() => false)
    b.node.dispatchEvent(ev('pointerdown'))
    vi.advanceTimersByTime(1000); expect(b.cb).not.toHaveBeenCalled()
  })
})
