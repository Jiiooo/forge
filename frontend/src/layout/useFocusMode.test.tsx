import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { useFocusMode } from './useFocusMode'
import { usePanelSize, type LayoutStore } from './usePanelSize'

afterEach(() => { cleanup(); document.body.innerHTML = ''; vi.restoreAllMocks() })

const withFs = (el: Element | null) => Object.defineProperty(document, 'fullscreenElement', { value: el, configurable: true })

describe('useFocusMode (D10, D11)', () => {
  it('toggle menyalakan fokus dan meminta fullscreen; keluar memanggil exitFullscreen', () => {
    const req = vi.fn(() => Promise.resolve())
    const exit = vi.fn(() => Promise.resolve())
    document.documentElement.requestFullscreen = req
    document.exitFullscreen = exit
    withFs(null)
    const { result } = renderHook(() => useFocusMode(false))
    act(() => result.current.toggle())
    expect(result.current.focus).toBe(true)
    expect(req).toHaveBeenCalled()
    withFs(document.documentElement)
    act(() => result.current.toggle())
    expect(result.current.focus).toBe(false)
    expect(exit).toHaveBeenCalled()
  })
  it('tanpa Fullscreen API (iOS): fokus saja, Esc keluar', () => {
    document.documentElement.requestFullscreen = undefined as never
    withFs(null)
    const { result } = renderHook(() => useFocusMode(false))
    act(() => result.current.enter())
    expect(result.current.focus).toBe(true)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(result.current.focus).toBe(false)
  })
  it('fullscreenchange ke false (Esc browser) mematikan fokus', () => {
    document.documentElement.requestFullscreen = vi.fn(() => Promise.resolve())
    withFs(null)
    const { result } = renderHook(() => useFocusMode(false))
    act(() => result.current.enter())
    withFs(null)
    act(() => { document.dispatchEvent(new Event('fullscreenchange')) })
    expect(result.current.focus).toBe(false)
  })
  it('Esc diabaikan saat dialog terbuka, menu/alat aktif', () => {
    document.documentElement.requestFullscreen = undefined as never
    withFs(null)
    const { result, rerender } = renderHook(({ b }) => useFocusMode(b), { initialProps: { b: false } })
    act(() => result.current.enter())
    const dlg = document.createElement('div'); dlg.setAttribute('role', 'dialog'); document.body.appendChild(dlg)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(result.current.focus).toBe(true)
    dlg.remove()
    rerender({ b: true })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(result.current.focus).toBe(true)
    rerender({ b: false })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(result.current.focus).toBe(false)
  })
  it('F11 dan Shift+F: preventDefault; diabaikan saat mengetik di input', () => {
    document.documentElement.requestFullscreen = undefined as never
    withFs(null)
    const { result } = renderHook(() => useFocusMode(false))
    const ev = new KeyboardEvent('keydown', { key: 'F11', cancelable: true, bubbles: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(result.current.focus).toBe(true)
    act(() => result.current.exit())
    const input = document.createElement('input'); document.body.appendChild(input)
    const ev2 = new KeyboardEvent('keydown', { key: 'F', shiftKey: true, cancelable: true, bubbles: true })
    act(() => { input.dispatchEvent(ev2) })
    expect(ev2.defaultPrevented).toBe(false)
    expect(result.current.focus).toBe(false)
    const ev3 = new KeyboardEvent('keydown', { key: 'F', shiftKey: true, cancelable: true, bubbles: true })
    act(() => { window.dispatchEvent(ev3) })
    expect(result.current.focus).toBe(true)
  })
  it('fokus tidak menyentuh ukuran panel tersimpan; CSS menyembunyikan panel', () => {
    document.documentElement.requestFullscreen = undefined as never
    const update = vi.fn()
    const store: LayoutStore = { layout: { sideW: 333 }, update }
    function H() {
      const f = useFocusMode(false)
      const s = usePanelSize('sideW', 300, 220, 520, store)
      return <button onClick={f.toggle}>{f.focus ? 'on' : 'off'}:{s.size}</button>
    }
    render(<H />)
    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button').textContent).toBe('on:333')
    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button').textContent).toBe('off:333')
    expect(update).not.toHaveBeenCalled()
    const css = readFileSync('src/App.css', 'utf8')
    expect(css).toMatch(/\.focus-mode \.side[^{]*\.splitter[^{]*\.trade-wrap[^{]*\.mnav[^{]*\{ display: none/)
  })
})
