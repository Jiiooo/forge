import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AlertRow } from '../api'
import { AlertLines } from './AlertChartLines'

afterEach(cleanup)

const row = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: 'alert0001', account_id: 'ex1', symbol: 'BTCUSD', cond: 'cross', price: 100, ref_side: -1, message: '', status: 'active',
  version: 7, created_at: 1, updated_at: 1, fired_at: null, fired_price: null, ...over })

function fakeChart() {
  const overlays: any[] = []
  const chart = {
    getDataList: () => [{ timestamp: 1000 }],
    removeOverlay: vi.fn(() => { overlays.length = 0 }),
    createOverlay: vi.fn((cfg: any) => { overlays.push(cfg); return cfg.id }),
    overrideOverlay: vi.fn(),
    convertToPixel: vi.fn(() => ({ y: 80 })),
  }
  return { chart: chart as never, overlays, spy: chart }
}

const dragTo = (cfg: any, price: number) => {
  cfg.onClick({ overlay: { id: cfg.id } })                                   // pilih dulu
  cfg.onPressedMoveEnd({ overlay: { id: cfg.id, points: [{ timestamp: 1000, value: price }] } })
}

describe('AlertLines (garis geser)', () => {
  it('membuat satu garis per alert aktif simbol ini; tersembunyi saat replay', () => {
    const f = fakeChart()
    const { rerender } = render(<AlertLines chart={f.chart} alerts={[row(), row({ id: 'b', symbol: 'XAUUSD' }), row({ id: 'c', status: 'fired' })]}
                                            symbol="BTCUSD" monitored digits={2} hidden={false} onMove={vi.fn()} />)
    expect(f.overlays.map((o) => o.id)).toEqual(['alert0001'])
    expect(f.overlays[0].extendData).toMatchObject({ label: '⏰ 100.00', color: '#ff9800', dashed: false })
    rerender(<AlertLines chart={f.chart} alerts={[row()]} symbol="BTCUSD" monitored digits={2} hidden onMove={vi.fn()} />)
    expect(f.overlays).toHaveLength(0)
  })

  it('akun tidak dipantau → abu-abu putus-putus', () => {
    const f = fakeChart()
    render(<AlertLines chart={f.chart} alerts={[row()]} symbol="BTCUSD" monitored={false} digits={2} hidden={false} onMove={vi.fn()} />)
    expect(f.overlays[0].extendData).toMatchObject({ color: '#787b86', dashed: true })
    expect(f.overlays[0].extendData.label).toMatch(/tidak dipantau/)
  })

  it('geser lalu konfirmasi → onMove dengan garis (versi) dan harga baru', async () => {
    const f = fakeChart()
    const onMove = vi.fn(async () => null)
    render(<AlertLines chart={f.chart} alerts={[row()]} symbol="BTCUSD" monitored digits={2} hidden={false} onMove={onMove} />)
    act(() => dragTo(f.overlays[0], 105.126))
    fireEvent.click(await screen.findByLabelText('Konfirmasi geser alert', { selector: 'button' }))
    await waitFor(() => expect(onMove).toHaveBeenCalledTimes(1))
    const [line, price] = onMove.mock.calls[0] as unknown as [{ id: string; version: number }, number]
    expect(line).toMatchObject({ id: 'alert0001', version: 7 })
    expect(price).toBe(105.13)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('konflik/galat dari server ditampilkan di chip; batal mengembalikan garis tanpa memanggil onMove', async () => {
    const f = fakeChart()
    const onMove = vi.fn(async () => 'Alert sudah diubah di perangkat lain — dimuat ulang')
    render(<AlertLines chart={f.chart} alerts={[row()]} symbol="BTCUSD" monitored digits={2} hidden={false} onMove={onMove} />)
    act(() => dragTo(f.overlays[0], 120))
    fireEvent.click(await screen.findByLabelText('Konfirmasi geser alert', { selector: 'button' }))
    expect((await screen.findByRole('dialog')).textContent).toMatch(/diubah di perangkat lain/)
    cleanup()
    const g = fakeChart()
    const onMove2 = vi.fn(async () => null)
    render(<AlertLines chart={g.chart} alerts={[row()]} symbol="BTCUSD" monitored digits={2} hidden={false} onMove={onMove2} />)
    act(() => dragTo(g.overlays[0], 120))
    fireEvent.click(await screen.findByLabelText('Batalkan geser alert'))
    expect(onMove2).not.toHaveBeenCalled()
    expect(g.spy.overrideOverlay).toHaveBeenCalledWith(expect.objectContaining({ id: 'alert0001', lock: true }))
  })

  it('harga sama dengan level tidak membuka chip', () => {
    const f = fakeChart()
    render(<AlertLines chart={f.chart} alerts={[row()]} symbol="BTCUSD" monitored digits={2} hidden={false} onMove={vi.fn()} />)
    act(() => dragTo(f.overlays[0], 100))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
