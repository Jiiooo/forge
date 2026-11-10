import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePanelSize, type LayoutStore } from './usePanelSize'
import type { LayoutPrefs } from '../store'

function mk(layout?: LayoutPrefs) {
  const update = vi.fn()
  const store: LayoutStore = { layout, update }
  return { store, update }
}

describe('usePanelSize', () => {
  it('memakai default lalu clamp ke batas', () => {
    const { store } = mk()
    expect(renderHook(() => usePanelSize('sideW', 300, 220, 520, store)).result.current.size).toBe(300)
    expect(renderHook(() => usePanelSize('sideW', 300, 220, 250, store)).result.current.size).toBe(250)
  })
  it('seret hanya state lokal; commit menulis prefs sekali dan membuka lipatan', () => {
    const { store, update } = mk()
    const { result } = renderHook(() => usePanelSize('sideW', 300, 220, 520, store, 'sideCollapsed'))
    act(() => result.current.onDrag(400))
    expect(result.current.size).toBe(400)
    expect(update).not.toHaveBeenCalled()
    act(() => result.current.commit(900))
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0][0]({})).toEqual({ sideW: 520, sideCollapsed: false })
  })
  it('lipat, buka, dan reset', () => {
    const { store, update } = mk({ sideW: 350, sideCollapsed: true })
    const { result } = renderHook(() => usePanelSize('sideW', 300, 220, 520, store, 'sideCollapsed'))
    expect(result.current.collapsed).toBe(true)
    act(() => result.current.toggle())
    expect(update.mock.calls[0][0]({ sideW: 350, sideCollapsed: true })).toEqual({ sideW: 350, sideCollapsed: false })
    act(() => result.current.reset())
    expect(update.mock.calls[1][0]({ sideW: 350 })).toEqual({ sideCollapsed: false })
  })
  it('nilai prefs rusak jatuh ke default; jendela mengecil mengunci ulang', () => {
    const bad = { sideW: 'x' } as unknown as LayoutPrefs
    expect(renderHook(() => usePanelSize('sideW', 300, 220, 520, mk(bad).store)).result.current.size).toBe(300)
    const { store } = mk({ sideW: 500 })
    const { result, rerender } = renderHook(({ max }) => usePanelSize('sideW', 300, 220, max, store), { initialProps: { max: 520 } })
    expect(result.current.size).toBe(500)
    rerender({ max: 400 })
    expect(result.current.size).toBe(400)
  })
})
