import { describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { ChartTypeFavs, ChartTypeMenu } from './ChartTypeMenu'
import { paintBand, bandHeight, snapshotFileName, watermarkLine } from './snapshot'

import { afterEach } from 'vitest'
afterEach(cleanup)
describe('ChartTypeMenu', () => {
  const setup = (over = {}) => {
    const p = { value: 'candle_solid' as const, favorites: [] as never[], onChange: vi.fn(), onToggleFav: vi.fn(), ...over }
    render(<ChartTypeMenu {...p} />)
    return p
  }
  it('membuka menu, memilih tipe, menu menutup', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: /Tipe chart: Candles/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Heikin Ashi/ }))
    expect(p.onChange).toHaveBeenCalledWith('heikin')
    expect(screen.queryByRole('menu')).toBeNull()
  })
  it('bintang mengubah favorit tanpa menutup menu', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: /Tipe chart/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Favorit Line' }))
    expect(p.onToggleFav).toHaveBeenCalledWith('line')
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(p.onChange).not.toHaveBeenCalled()
  })
  it('tipe T12b yang dibatalkan tidak tampil; 13 tipe semua bisa dipilih', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Tipe chart/ }))
    expect(screen.queryByRole('menuitemradio', { name: /Renko|Kagi|footprint|Time price/ })).toBeNull()
    expect(screen.queryByText(/segera|bid\/ask/)).toBeNull()
    const items = screen.getAllByRole('menuitemradio') as HTMLButtonElement[]
    expect(items).toHaveLength(13)
    expect(items.every((b) => !b.disabled)).toBe(true)
  })
  it('keyboard: panah bawah memindah fokus, Esc menutup', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /Tipe chart/ }))
    const menu = screen.getByRole('menu')
    const first = document.activeElement as HTMLElement
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).not.toBe(first)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })
  it('tombol favorit di topbar memilih tipe', () => {
    const onChange = vi.fn()
    render(<ChartTypeFavs value="area" favorites={['line', 'area']} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Line' }))
    expect(onChange).toHaveBeenCalledWith('line')
    expect(screen.getByRole('button', { name: 'Area' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('snapshot', () => {
  const d = new Date(Date.UTC(2026, 10, 12, 0, 51))
  it('nama file mengikuti zona waktu pengaturan', () => {
    expect(snapshotFileName('XAUUSD', 'M5', d, 'UTC')).toBe('TradeDesk_XAUUSD_M5_2026-11-12_0051.png')
    expect(snapshotFileName('XAUUSD', 'M5', d, 'Asia/Jakarta')).toBe('TradeDesk_XAUUSD_M5_2026-11-12_0751.png')
    expect(snapshotFileName('EUR/USD m', 'H1', d, 'UTC')).toBe('TradeDesk_EUR_USD_m_H1_2026-11-12_0051.png')
  })
  it('zona waktu tidak valid jatuh ke zona PC tanpa error', () => {
    expect(() => snapshotFileName('X', 'M1', d, 'Bukan/Zona')).not.toThrow()
  })
  it('baris watermark: simbol · TF · akun · waktu · TradeDesk', () => {
    expect(watermarkLine({ symbol: 'XAUUSD', tf: 'M5', account: 'Exness 123', timezone: 'Asia/Jakarta' }, d))
      .toBe('XAUUSD · M5 · Exness 123 · 2026-11-12 07:51 · TradeDesk')
  })
  it('pita watermark digambar di bawah gambar dengan tinggi proporsional', () => {
    const fills: number[][] = []
    const texts: [string, number, number][] = []
    const ctx = { fillRect: (...a: number[]) => fills.push(a), fillText: (t: string, x: number, y: number) => texts.push([t, x, y]) } as unknown as CanvasRenderingContext2D
    const band = bandHeight(1000)
    expect(band).toBe(50)
    paintBand(ctx, 800, 1000, band, 'teks', '#000')
    expect(fills[0]).toEqual([0, 1000, 800, 50])
    expect(texts[0][0]).toBe('teks')
    expect(texts[0][2]).toBe(1025)
  })
})
