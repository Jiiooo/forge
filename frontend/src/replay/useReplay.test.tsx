import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'

const T0 = Date.UTC(2026, 0, 5)
const M15 = 15 * 60_000
const bars = Array.from({ length: 300 }, (_, i) => ({ t: T0 + i * M15, o: 100, h: 101, l: 99, c: 100 + (i % 3), v: 1 }))

const mocks = vi.hoisted(() => ({
  candles: vi.fn(), symbolInfo: vi.fn(), accountSnapshot: vi.fn(), saveReplaySession: vi.fn(),
  replaySessions: vi.fn(), replaySession: vi.fn(), deleteReplaySession: vi.fn(),
}))
vi.mock('../api', () => ({ api: mocks }))

import { JournalTab } from './JournalTab'
import { ReplayBar } from './ReplayBar'
import { useReplay } from './useReplay'

beforeEach(() => {
  mocks.candles.mockImplementation(async (_a: string, _s: string, _tf: string, limit: number, to?: number) =>
    ({ offset_known: true, bars: bars.filter((b) => to === undefined || b.t <= to).slice(-limit) }))
  mocks.symbolInfo.mockResolvedValue({ bid: 100, ask: 100.5, digits: 2, volume_min: 0.01, volume_max: 10, volume_step: 0.01,
                                       trade_tick_value: 1, trade_tick_size: 0.01 })
  mocks.accountSnapshot.mockResolvedValue({ currency: 'USD' })
  mocks.saveReplaySession.mockResolvedValue({})
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

async function started() {
  const h = renderHook(() => useReplay('ex1', 'BTCUSD', 'M15'))
  await act(async () => { h.result.current.pickBar(T0 + 100 * M15) })
  await waitFor(() => expect(h.result.current.sim.ready).toBe(true))
  await waitFor(() => expect(h.result.current.state.loading).toBe(false))
  return h
}

describe('useReplay + simulasi', () => {
  it('BUY membuka posisi, tutup; keluar dengan trade → POST sekali dengan id sama', async () => {
    const h = await started()
    act(() => { expect(h.result.current.trade('buy', 0.1)).toBeNull() })
    expect(h.result.current.sim.positions).toHaveLength(1)
    act(() => h.result.current.closePos(h.result.current.sim.positions[0].id))
    expect(h.result.current.sim.positions).toHaveLength(0)
    expect(h.result.current.sim.summary.n).toBe(1)
    act(() => h.result.current.exit())
    await waitFor(() => expect(mocks.saveReplaySession).toHaveBeenCalledTimes(1))
    const [body, keepalive] = mocks.saveReplaySession.mock.calls[0]
    expect(body.trades).toHaveLength(1)
    expect(body.account_id).toBe('ex1')
    expect(body.symbol).toBe('BTCUSD')
    expect(body.tf).toBe('M15')
    expect(body.start_ms).toBe(T0 + 100 * M15)
    expect(keepalive).toBe(false)
    await waitFor(() => expect(h.result.current.notice).toMatch(/Sesi replay selesai: 1 transaksi.*dicatat di Jurnal/))
    expect(h.result.current.mode).toBe('off')
  })

  it('keluar dengan posisi terbuka: di-Flat dulu lalu disimpan; tanpa trade tidak ada POST', async () => {
    const h = await started()
    act(() => { h.result.current.trade('sell', 0.1) })
    act(() => h.result.current.exit())
    await waitFor(() => expect(mocks.saveReplaySession).toHaveBeenCalledTimes(1))
    expect(mocks.saveReplaySession.mock.calls[0][0].trades[0].reason).toBe('flat')
    const h2 = await started()
    act(() => h2.result.current.exit())
    expect(mocks.saveReplaySession).toHaveBeenCalledTimes(1)
  })

  it('pagehide mengirim sesi berisi trade lewat keepalive', async () => {
    const h = await started()
    act(() => { h.result.current.trade('buy', 0.1) })
    window.dispatchEvent(new Event('pagehide'))
    expect(mocks.saveReplaySession).toHaveBeenCalledTimes(1)
    expect(mocks.saveReplaySession.mock.calls[0][1]).toBe(true)
  })

  it('mundur dinonaktifkan selama ada posisi terbuka', async () => {
    const h = await started()
    const before = h.result.current.state.cursorTime
    act(() => { h.result.current.trade('buy', 0.1) })
    act(() => h.result.current.step(-1))
    expect(h.result.current.state.cursorTime).toBe(before)
    expect(h.result.current.sim.message).toMatch(/Mundur dinonaktifkan/)
    act(() => h.result.current.flat())
    act(() => h.result.current.step(-1))
    expect(h.result.current.state.cursorTime).toBe((before as number) - M15)
  })

  it('lot tidak valid ditolak', async () => {
    const h = await started()
    act(() => { expect(h.result.current.trade('buy', 0.005)).toMatch(/minimal/) })
    expect(h.result.current.sim.positions).toHaveLength(0)
  })

  it('maju satu bar memicu SL', async () => {
    const h = await started()
    act(() => { expect(h.result.current.trade('buy', 0.1, 99.5)).toBeNull() })
    await act(async () => { h.result.current.step(1) })
    expect(h.result.current.sim.positions).toHaveLength(0)
    expect(h.result.current.sim.message).toMatch(/SL/)
    expect(h.result.current.sim.summary.n).toBe(1)
  })
})

describe('ReplayBar trading', () => {
  it('tombol BUY/SELL/Flat/tutup dan ringkasan', () => {
    const trade = vi.fn(() => null)
    const flat = vi.fn()
    const closePos = vi.fn()
    const r = {
      mode: 'play', state: { active: true, playing: false, speed: 1, baseTf: 'M15', cursorTime: T0, atEnd: false, loading: false, message: '', version: 1 },
      source: undefined, notice: '', savedCount: 0, clearNotice: vi.fn(),
      sim: { ready: true, spec: null, currency: 'USD', floating: 12.3, hasOpen: true, message: '',
             positions: [{ id: 's1', side: 'buy', lot: 0.1, open: 100, pl: 12.3 }],
             summary: { n: 3, result: 5, winRate: 66.7, profitFactor: 2, maxDrawdown: 1 } },
      startPick: vi.fn(), cancelPick: vi.fn(), pickBar: vi.fn(), jumpTo: vi.fn(), repick: vi.fn(), exit: vi.fn(), toggle: vi.fn(),
      step: vi.fn(), togglePlay: vi.fn(), setSpeed: vi.fn(), trade, closePos, flat,
    } as never
    render(<ReplayBar replay={r} />)
    fireEvent.change(screen.getByLabelText('SL replay'), { target: { value: '99.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'BUY' }))
    expect(trade).toHaveBeenCalledWith('buy', 0.1, 99.5, undefined)
    fireEvent.click(screen.getByRole('button', { name: 'SELL' }))
    expect(trade).toHaveBeenLastCalledWith('sell', 0.1, 99.5, undefined)
    fireEvent.click(screen.getByText('Flat'))
    expect(flat).toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Tutup posisi buy 0.1'))
    expect(closePos).toHaveBeenCalledWith('s1')
    expect(screen.getByLabelText('Ringkasan replay').textContent).toMatch(/Terbuka \+12\.30 · Hasil \+5\.00 USD · 3 trx, WR 67%/)
  })
})

describe('JournalTab', () => {
  const row = { id: 'sess0001', account_id: 'ex1', symbol: 'BTCUSD', tf: 'M15', start_ms: T0, end_ms: T0 + 3_600_000, result: 12.5,
                win_rate: 50, summary: { n: 2, currency: 'USD' }, created_at: T0, n_trades: 2 }

  it('daftar sesi, detail trade, dan hapus dengan konfirmasi', async () => {
    mocks.replaySessions.mockResolvedValue([row])
    mocks.replaySession.mockResolvedValue({ ...row, trades: [
      { side: 'buy', lot: 0.1, open: 100, close: 101, reason: 'sl', ambiguous: true, pl: -3, t_close: T0 },
      { side: 'sell', lot: 0.1, open: 100, close: 98, reason: 'manual', pl: 15.5, t_close: T0 }] })
    mocks.deleteReplaySession.mockResolvedValue({ deleted: true })
    render(<JournalTab accountId="ex1" refreshKey={0} />)
    expect(await screen.findByText(/BTCUSD M15/)).toBeTruthy()
    expect(screen.getByText('2 trx')).toBeTruthy()
    fireEvent.click(screen.getByText(/BTCUSD M15/))
    expect(await screen.findByText('SL (SL&TP)')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Hapus sesi BTCUSD'))
    expect(mocks.deleteReplaySession).not.toHaveBeenCalled()           // butuh konfirmasi
    mocks.replaySessions.mockResolvedValue([])
    fireEvent.click(screen.getByText('Ya, hapus'))
    await waitFor(() => expect(mocks.deleteReplaySession).toHaveBeenCalledWith('ex1', 'sess0001'))
    await waitFor(() => expect(screen.queryByText(/BTCUSD M15/)).toBeNull())
  })

  it('batal konfirmasi tidak menghapus', async () => {
    mocks.replaySessions.mockResolvedValue([row])
    render(<JournalTab accountId="ex1" refreshKey={0} />)
    await screen.findByText(/BTCUSD M15/)
    fireEvent.click(screen.getByLabelText('Hapus sesi BTCUSD'))
    fireEvent.click(screen.getByText('Batal'))
    expect(mocks.deleteReplaySession).not.toHaveBeenCalled()
  })
})
