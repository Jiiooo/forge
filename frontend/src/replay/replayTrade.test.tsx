import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TradeDetail } from '../journal/TradeDetail'
import type { JournalTrade } from '../api'
import { exitDeals, LEAD_BARS, startMs, tfForDuration, visibleExits, type TradeDeal } from './replayTrade'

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
