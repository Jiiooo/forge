import { describe, expect, it } from 'vitest'
import { Sim, summarize, validateLot, type SimBar, type SimSpec, type SimTrade } from './sim'

// tick_value/tick_size = 1/0.01 = 100 per 1.0 harga per lot → 0,10 lot = 10 per 1.0
const SPEC: SimSpec = { tickValue: 1, tickSize: 0.01, spread: 0.5, volumeMin: 0.01, volumeMax: 10, volumeStep: 0.01, digits: 2 }
const bar = (t: number, o: number, h: number, l: number, c: number): SimBar => ({ timestamp: t, open: o, high: h, low: l, close: c })

describe('P/L dan spread', () => {
  it('BUY diisi di close+spread dan ditutup di close (bid)', () => {
    const s = new Sim(SPEC)
    const r = s.open('buy', 0.1, bar(1, 100, 101, 99, 100))
    expect('pos' in r && r.pos.open).toBe(100.5)
    const tr = s.close('s1', bar(2, 100, 103, 100, 102))!
    expect(tr.close).toBe(102)
    expect(tr.pl).toBeCloseTo((102 - 100.5) * 0.1 * 100)      // 15
  })
  it('SELL diisi di close dan ditutup di ask (close+spread)', () => {
    const s = new Sim(SPEC)
    s.open('sell', 0.1, bar(1, 100, 101, 99, 100))
    const tr = s.close('s1', bar(2, 100, 100, 97, 98))!
    expect(tr.close).toBe(98.5)
    expect(tr.pl).toBeCloseTo((100 - 98.5) * 0.1 * 100)
  })
  it('P/L mengambang memakai sisi harga yang benar', () => {
    const s = new Sim(SPEC)
    s.open('buy', 1, bar(1, 100, 100, 100, 100))
    expect(s.floatingTotal(101)).toBeCloseTo((101 - 100.5) * 100)
  })
})

describe('SL/TP', () => {
  it('tidak dicek di bar entry; dicek mulai bar berikutnya', () => {
    const s = new Sim(SPEC)
    s.open('buy', 0.1, bar(10, 100, 100, 100, 100), 99, 105)
    expect(s.onBar(bar(10, 100, 120, 50, 100))).toEqual([])   // bar yang sama: diabaikan walau menyentuh
    expect(s.hasOpen).toBe(true)
    const [t] = s.onBar(bar(11, 100, 101, 98.5, 100))
    expect(t.reason).toBe('sl')
    expect(t.close).toBe(99)
    expect(t.ambiguous).toBeUndefined()
  })
  it('TP BUY dan SELL', () => {
    const s = new Sim(SPEC)
    s.open('buy', 0.1, bar(1, 100, 100, 100, 100), undefined, 102)
    s.open('sell', 0.1, bar(1, 100, 100, 100, 100), undefined, 98)
    const closed = s.onBar(bar(2, 100, 102.5, 97.5, 100))
    expect(closed.map((c) => [c.side, c.reason, c.close])).toEqual([['buy', 'tp', 102], ['sell', 'tp', 98]])
  })
  it('SL dan TP di bar yang sama → SL dulu + ambiguous', () => {
    const s = new Sim(SPEC)
    s.open('buy', 0.1, bar(1, 100, 100, 100, 100), 99, 102)
    const [t] = s.onBar(bar(2, 100, 103, 98, 100))
    expect(t.reason).toBe('sl')
    expect(t.ambiguous).toBe(true)
  })
  it('gap melewati SL/TP → isi di open bar itu', () => {
    const s = new Sim(SPEC)
    s.open('buy', 0.1, bar(1, 100, 100, 100, 100), 99, 105)
    s.open('sell', 0.1, bar(1, 100, 100, 100, 100), 101, 95)
    const closed = s.onBar(bar(2, 90, 92, 89, 91))            // gap turun: BUY kena SL @90, SELL kena TP @90
    expect(closed.map((c) => [c.side, c.reason, c.close])).toEqual([['buy', 'sl', 90], ['sell', 'tp', 90]])
  })
  it('validasi arah SL/TP terhadap harga masuk', () => {
    const s = new Sim(SPEC)
    const b = bar(1, 100, 100, 100, 100)
    expect(s.open('buy', 0.1, b, 101)).toHaveProperty('error')
    expect(s.open('buy', 0.1, b, undefined, 100.4)).toHaveProperty('error')
    expect(s.open('sell', 0.1, b, 99)).toHaveProperty('error')
    expect(s.open('sell', 0.1, b, undefined, 101)).toHaveProperty('error')
    expect(s.open('buy', 0.1, b, -1)).toHaveProperty('error')
    expect(s.hasOpen).toBe(false)
  })
})

describe('Flat, lot, ringkasan', () => {
  it('Flat menutup semua posisi', () => {
    const s = new Sim(SPEC)
    s.open('buy', 0.1, bar(1, 100, 100, 100, 100))
    s.open('sell', 0.2, bar(1, 100, 100, 100, 100))
    const closed = s.flat(bar(2, 100, 100, 100, 101))
    expect(closed).toHaveLength(2)
    expect(closed.every((c) => c.reason === 'flat')).toBe(true)
    expect(s.hasOpen).toBe(false)
    expect(s.trades).toHaveLength(2)
  })
  it('lot divalidasi terhadap min/max/step', () => {
    expect(validateLot(0.1, SPEC)).toBeNull()
    expect(validateLot(0.005, SPEC)).toMatch(/minimal/)
    expect(validateLot(11, SPEC)).toMatch(/maksimal/)
    expect(validateLot(0.015, SPEC)).toMatch(/kelipatan/)
    expect(validateLot(NaN, SPEC)).toMatch(/angka/)
    expect(validateLot(0, SPEC)).toMatch(/angka/)
    expect(new Sim(SPEC).open('buy', 0.015, bar(1, 1, 1, 1, 1))).toHaveProperty('error')
  })
  it('ringkasan: jumlah, hasil, win rate, profit factor, drawdown maks', () => {
    const t = (pl: number): SimTrade => ({ id: 'x', side: 'buy', lot: 1, open: 1, close: 1, t_open: 0, t_close: 0, pl, reason: 'manual' })
    const s = summarize([t(10), t(-4), t(-8), t(6), t(-2)])   // ekuitas 10,6,-2,4,2 → puncak 10, lembah -2 → DD 12
    expect(s.n).toBe(5)
    expect(s.result).toBe(2)
    expect(s.winRate).toBe(40)
    expect(s.profitFactor).toBeCloseTo(16 / 14)
    expect(s.maxDrawdown).toBe(12)
    expect(summarize([t(5)]).profitFactor).toBeNull()
    expect(summarize([])).toEqual({ n: 0, result: 0, winRate: null, profitFactor: null, maxDrawdown: 0 })
  })
})
