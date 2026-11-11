import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { api } from '../api'
import { ChartMenu, type ChartMenuProps } from './ChartMenu'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function setup(over: Partial<ChartMenuProps> = {}) {
  vi.spyOn(api, 'drawingTemplates').mockResolvedValue({ templates: [] } as never)
  const send = vi.spyOn(api, 'createCommand')
  const p: ChartMenuProps = {
    x: 50, y: 50, price: 101, digits: 2, bid: 100, ask: 100.3, drawingCount: 3, indicatorCount: 2, replaying: false,
    onClose: vi.fn(), onReset: vi.fn(), onAlert: vi.fn(), onPrefill: vi.fn(), onRemoveDrawings: vi.fn(), onRemoveIndicators: vi.fn(),
    onSettings: vi.fn(), ...over,
  }
  render(<ChartMenu {...p} />)
  return { p, send }
}

describe('ChartMenu', () => {
  it('item order hanya memanggil onPrefill dan tidak pernah memanggil API order (D1)', () => {
    const { p, send } = setup()
    fireEvent.click(screen.getByRole('menuitem', { name: /Sell limit @ 101\.00/ }))
    expect(p.onPrefill).toHaveBeenCalledWith({ side: 'sell', type: 'limit', label: 'Sell limit' }, 101)
    expect(send).not.toHaveBeenCalled()
    expect(p.onClose).toHaveBeenCalled()
  })
  it('Hapus gambar butuh konfirmasi: batal tidak menghapus, setuju menghapus', () => {
    const { p } = setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(screen.getByRole('menuitem', { name: /Hapus 3 gambar/ }))
    expect(confirm).toHaveBeenCalled()
    expect(p.onRemoveDrawings).not.toHaveBeenCalled()
    cleanup()
    const b = setup()
    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('menuitem', { name: /Hapus 3 gambar/ }))
    expect(b.p.onRemoveDrawings).toHaveBeenCalledTimes(1)
  })
  it('Hapus indikator batal → tidak terhapus', () => {
    const { p } = setup()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(screen.getByRole('menuitem', { name: /Hapus 2 indikator/ }))
    expect(p.onRemoveIndicators).not.toHaveBeenCalled()
  })
  it('replay / terkunci: item order nonaktif dengan alasan', () => {
    const { p } = setup({ replaying: true, orderLock: 'Chart sedang replay' })
    const it = screen.getByRole('menuitem', { name: /Order dari chart/ }) as HTMLButtonElement
    expect(it.disabled).toBe(true)
    expect(it.textContent).toContain('Chart sedang replay')
    fireEvent.click(it)
    expect(p.onPrefill).not.toHaveBeenCalled()
  })
  it('alert membawa harga kursor; Esc dan klik di luar menutup', () => {
    const { p } = setup()
    fireEvent.click(screen.getByRole('menuitem', { name: /Tambah alert di 101\.00/ }))
    expect(p.onAlert).toHaveBeenCalledWith(101)
    cleanup()
    const b = setup()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(b.p.onClose).toHaveBeenCalledTimes(1)
    fireEvent.pointerDown(document.body)
    expect(b.p.onClose).toHaveBeenCalledTimes(2)
  })
})
