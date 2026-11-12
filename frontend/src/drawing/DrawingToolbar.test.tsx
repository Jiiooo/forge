import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DEFAULT_DRAWING } from '../store'
import { toolForKey } from './catalog'
import { DrawingToolbar } from './DrawingToolbar'
import type { DrawingsApi } from './useDrawings'

afterEach(cleanup)

function api(over: Partial<DrawingsApi> = {}): DrawingsApi {
  return {
    ready: true, blockedReason: '', activeTool: null, selected: null, unsaved: 0, failing: 0, canUndo: true, canRedo: false,
    count: 3, message: '', list: [],
    startTool: vi.fn(), cancel: vi.fn(), finishFree: vi.fn(), undo: vi.fn(), redo: vi.fn(), update: vi.fn(), remove: vi.fn(),
    removeAll: vi.fn(), clone: vi.fn(), select: vi.fn(), clearMessage: vi.fn(), isPending: () => false, setExtra: vi.fn(), ...over,
  }
}

function setup(over: Partial<DrawingsApi> = {}, prefs = DEFAULT_DRAWING) {
  const d = api(over)
  const onPrefs = vi.fn()
  render(<DrawingToolbar chart={null} drawings={d} prefs={prefs} onPrefs={onPrefs} cursor="cross" onCursor={vi.fn()}
                         lockAll={false} onLockAll={vi.fn()} hidden={{ drawings: false, indicators: false, positions: false }}
                         onHidden={vi.fn()} onRemoveIndicators={vi.fn()} open={false} />)
  return { d, onPrefs }
}

describe('DrawingToolbar', () => {
  it('shortcut Alt+T/H memulai alat dan mencatat alat terakhir di grupnya', () => {
    const { d, onPrefs } = setup()
    fireEvent.keyDown(window, { key: 't', altKey: true })
    expect(d.startTool).toHaveBeenCalledWith('trendline', undefined)
    fireEvent.keyDown(window, { key: 'h', altKey: true })
    expect(d.startTool).toHaveBeenLastCalledWith('hline', undefined)
    expect(onPrefs).toHaveBeenLastCalledWith({ lastByGroup: { lines: 'hline' } })
  })

  it('shortcut diabaikan saat mengetik di input', () => {
    const { d } = setup()
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 't', altKey: true })
    expect(d.startTool).not.toHaveBeenCalled()
    input.remove()
  })

  it('Esc membatalkan, Delete menghapus terpilih, Ctrl+Z/Ctrl+Y undo/redo', () => {
    const sel = { id: 'x', tool: 'trendline' } as DrawingsApi['selected']
    const { d } = setup({ selected: sel })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(d.cancel).toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(d.remove).toHaveBeenCalledWith('x')
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(d.undo).toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true })
    expect(d.redo).toHaveBeenCalled()
  })

  it('flyout grup: pilih alat dan tandai favorit', () => {
    const { d, onPrefs } = setup()
    fireEvent.click(screen.getByLabelText('Menu Fibonacci & Gann'))
    fireEvent.click(screen.getByLabelText('Tambah favorit Trend-based fib extension'))
    expect(onPrefs).toHaveBeenCalledWith({ favorites: ['fibext'] })
    fireEvent.click(screen.getByText('Trend-based fib extension'))
    expect(d.startTool).toHaveBeenCalledWith('fibext', undefined)
  })

  it('ikon grup menampilkan alat terakhir dipakai', () => {
    setup({}, { ...DEFAULT_DRAWING, lastByGroup: { lines: 'ray' } })
    expect(screen.getByLabelText('Ray')).toBeTruthy()
  })

  it('D4: jam server belum diketahui → alat gambar nonaktif, shortcut tidak jalan', () => {
    const { d } = setup({ blockedReason: 'Menunggu jam server broker terdeteksi' })
    expect((screen.getByLabelText('Trend line') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(window, { key: 't', altKey: true })
    expect(d.startTool).not.toHaveBeenCalled()
  })

  it('D7: tanda "Belum tersimpan" hanya saat ada kegagalan', () => {
    setup({ failing: 1, unsaved: 2 })
    expect(screen.getByRole('status').textContent).toBe('Belum tersimpan (2)')
  })

  it('grup Pola aktif (batch 3d)', () => {
    const { d } = setup()
    fireEvent.click(screen.getByLabelText('Menu Pola'))
    fireEvent.click(screen.getByText('Elliott impulse wave (12345)'))
    expect(d.startTool).toHaveBeenCalledWith('elliott5', undefined)
  })

  it('grup Ikon: grid emoji memulai alat ikon dengan emoji terpilih, tombol grup ikut berganti', () => {
    const { d } = setup()
    fireEvent.click(screen.getByLabelText('Menu Ikon'))
    fireEvent.click(screen.getByLabelText('Ikon 🚀'))
    expect(d.startTool).toHaveBeenLastCalledWith('icon', { text: '🚀' })
    expect(screen.getByLabelText('Ikon').textContent).toBe('🚀')
  })

  it('tombol ★ menyalakan bar favorit', () => {
    const { onPrefs } = setup()
    fireEvent.click(screen.getByLabelText('Bar favorit'))
    expect(onPrefs).toHaveBeenCalledWith({ favbar: true })
  })

  it('panah submenu: hanya pada tombol bermenu, tidak pada tombol tanpa submenu', () => {
    setup()
    const caretIn = (label: string) => !!screen.getByRole('button', { name: label }).querySelector('.tool-caret')
    for (const l of ['Kursor', 'Zoom', 'Magnet', 'Sembunyikan', 'Hapus', 'Menu Alat garis']) expect(caretIn(l)).toBe(true)
    for (const l of ['Bar favorit', 'Ukur', 'Kunci semua gambar', 'Undo', 'Redo', 'Tetap di mode gambar', 'Trend line']) expect(caretIn(l)).toBe(false)
    for (const b of screen.getAllByRole('button')) {
      if (b.querySelector('.tool-caret')) expect(b.getAttribute('aria-haspopup')).toBe('menu')
    }
  })

  it('klik panah grup membuka submenu dan menandai aria-expanded', () => {
    setup()
    const more = screen.getByRole('button', { name: 'Menu Alat garis' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more.querySelector('.tool-caret')!)
    expect(screen.getByRole('menu', { name: 'Alat garis' })).toBeTruthy()
    expect(more.getAttribute('aria-expanded')).toBe('true')
  })

  it('toolForKey hanya Alt tanpa Ctrl/Meta', () => {
    expect(toolForKey({ altKey: true, ctrlKey: false, metaKey: false, key: 'v' })).toBe('vline')
    expect(toolForKey({ altKey: true, ctrlKey: true, metaKey: false, key: 'v' })).toBeNull()
    expect(toolForKey({ altKey: false, ctrlKey: false, metaKey: false, key: 'v' })).toBeNull()
    expect(toolForKey({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: true, key: 'R' })).toBe('rect')
    expect(toolForKey({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: true, key: 'T' })).toBeNull()
  })
})
