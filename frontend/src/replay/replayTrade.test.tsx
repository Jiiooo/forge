import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TradeDetail } from '../journal/TradeDetail'
import type { JournalTrade } from '../api'
import { exitDeals, LEAD_BARS, startMs, tfForDuration, visibleExits, sltpSegments, type TradeDeal } from './replayTrade'

const H = 3_600_000, D = 24 * H

describe('tfForDuration (D13)', () => {
  it.each([
    [0, 'M1'], [2 * H - 1, 'M1'], [2 * H, 'M5'], [12 * H - 1, 'M5'], [12 * H, 'M15'],
    [3 * D - 1, 'M15'], [3 * D, 'H1'], [14 * D - 1, 'H1'], [14 * D, 'H4'], [90 * D, 'H4'],
  ])('%d ms → %s', (ms, tf) => { expect(tfForDuration(ms)).toBe(tf) })
})

describe('startMs', () => {
  it('floor ke TF lalu mundur 100 bar', () => {
    const open = Date.UTC(2026, 10, 10, 10, 7, 30)
    expect(startMs(open, 'M5')).toBe(Date.UTC(2026, 10, 10, 10, 5) - LEAD_BARS * 5 * 60_000)
    expect(startMs(open, 'M1')).toBe(Date.UTC(2026, 10, 10, 10, 7) - LEAD_BARS * 60_000)
    expect(startMs(open, 'H4')).toBe(Date.UTC(2026, 10, 10, 8) - LEAD_BARS * 4 * H)
  })
})

const deals: TradeDeal[] = [
  { ticket: 1, time_ms: 1000, entry: 'in', side: 'buy', price: 10, volume: 1, profit: 0 },
  { ticket: 2, time_ms: 5000, entry: 'out', side: 'sell', price: 11, volume: 0.5, profit: 5 },
  { ticket: 3, time_ms: 9000, entry: 'out', side: 'sell', price: 12, volume: 0.5, profit: 10 },
]
describe('visibleExits (D14)', () => {
  it('deal pembuka bukan exit', () => { expect(exitDeals(deals).map((d) => d.ticket)).toEqual([2, 3]) })
  it('tersembunyi sebelum kursor lewat, muncul bertahap', () => {
    expect(visibleExits(deals, null)).toEqual([])
    expect(visibleExits(deals, 4999)).toEqual([])
    expect(visibleExits(deals, 5000).map((d) => d.ticket)).toEqual([2])
    expect(visibleExits(deals, 20000).map((d) => d.ticket)).toEqual([2, 3])
  })
})

afterEach(cleanup)
const trade: JournalTrade = {
  account_id: 'a1', position_id: 7, seq: 0, symbol: 'XAUUSD', side: 'buy', open_ms: 1000, close_ms: 9000, volume: 1, open_price: 10,
  close_price: 12, initial_sl: 9, initial_tp: null, net: 5, r_multiple: 1, source: 'manual', status: 'closed',
  note: '', tags: [], note_version: 0, files: 0, currency: 'USD',
}
const detail = (extra: { disabled?: string; t?: JournalTrade } = {}, onReplay = vi.fn()) => {
  render(<TradeDetail trade={extra.t ?? trade} accountName="X" tagSuggestions={[]} onClose={() => {}} onChanged={() => {}}
                      onOpenChart={() => {}} onReplayTrade={onReplay} replayDisabled={extra.disabled} />)
  return onReplay
}
describe('tombol Replay trade ini', () => {
  it('memanggil handler dengan trade', () => {
    const fn = detail()
    fireEvent.click(screen.getByText('Replay trade ini'))
    expect(fn).toHaveBeenCalledWith(trade)
  })
  it('nonaktif dengan alasan bila akun tidak aktif', () => {
    const fn = detail({ disabled: 'Akun tidak aktif' })
    const b = screen.getByText('Replay trade ini') as HTMLButtonElement
    expect(b.disabled).toBe(true)
    expect(screen.getByText('Akun tidak aktif')).toBeTruthy()
    fireEvent.click(b)
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('sltpSegments (T15B-2, D10)', () => {
  const init = { sl: 90, tp: 120 }
  const row = (time_ms: number, sl: number | null, tp: number | null, prev_sl: number | null, prev_tp: number | null, exact = 1) =>
    ({ time_ms, sl, tp, prev_sl, prev_tp, exact })
  const of = (s: ReturnType<typeof sltpSegments>, k: 'sl' | 'tp') => s.filter((g) => g.kind === k)

  it('riwayat jadi segmen bertangga', () => {
    const s = sltpSegments([row(2000, 95, 120, 90, 120)], 1000, 5000, 5000, init)
    expect(of(s, 'sl').map((g) => [g.from, g.to, g.price])).toEqual([[1000, 2000, 90], [2000, 5000, 95]])
    expect(of(s, 'tp').map((g) => [g.from, g.to, g.price])).toEqual([[1000, 5000, 120]])
    expect(of(s, 'sl')[1].changed).toBe(true)
  })
  it('perubahan setelah kursor tersembunyi, ujung = kursor', () => {
    const s = sltpSegments([row(4000, 100, 120, 90, 120)], 1000, 5000, 3000, init)
    expect(of(s, 'sl').map((g) => [g.from, g.to, g.price])).toEqual([[1000, 3000, 90]])
  })
  it('fallback datar bila riwayat kosong, berakhir di min(kursor,end)', () => {
    const s = sltpSegments([], 1000, 2500, 9000, init)
    expect(s.map((g) => [g.kind, g.from, g.to, g.price])).toEqual([['sl', 1000, 2500, 90], ['tp', 1000, 2500, 120]])
  })
  it('SL null memutus segmen', () => {
    const s = sltpSegments([row(2000, null, 120, 90, 120), row(3000, 92, 120, null, 120)], 1000, 5000, 5000, init)
    expect(of(s, 'sl').map((g) => [g.from, g.to, g.price])).toEqual([[1000, 2000, 90], [3000, 5000, 92]])
  })
  it('exact=0 ditandai, baseline tidak dihitung perubahan', () => {
    const s = sltpSegments([row(1000, 90, 120, null, null), row(2000, 95, 120, 90, 120, 0)], 1000, 5000, 5000, init)
    expect(of(s, 'sl')[0].changed).toBe(false)
    expect(of(s, 'sl')[1].exact).toBe(false)
  })
})

describe('sltpSegments: SL dipasang belakangan (review Opus)', () => {
  it('posisi tanpa SL/TP lalu SL dipasang: segmen mulai di waktu pemasangan, bukan di entry', () => {
    const rows = [
      { time_ms: 1000, sl: null, tp: null, prev_sl: null, prev_tp: null, exact: 1, source: 'awal' },
      { time_ms: 5000, sl: 90, tp: null, prev_sl: null, prev_tp: null, exact: 1, source: 'luar' },
    ]
    const segs = sltpSegments(rows, 1000, 9000, 9000, { sl: null, tp: null })
    expect(segs).toEqual([{ from: 5000, to: 9000, price: 90, kind: 'sl', exact: true, changed: true }])
  })
})
