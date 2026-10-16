import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, normalizePrefs } from './store'

describe('normalizePrefs', () => {
  it('data kosong/rusak kembali ke bawaan', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS)
    expect(normalizePrefs('rusak')).toEqual(DEFAULT_PREFS)
  })

  it('membuang nilai yang tidak dikenal tanpa merusak yang valid', () => {
    const p = normalizePrefs({
      account: 'ex1',
      perAccount: { ex1: { symbol: 'XAUUSD', tf: 'H1' }, ex2: { symbol: 'EURUSD', tf: 'X9' } },
      chartType: 'pie',
      indicators: [{ name: 'MA', params: [5, 10] }, { name: 'HACK', params: [1] }, { name: 'RSI', params: [-1] }],
    })
    expect(p.account).toBe('ex1')
    expect(p.perAccount).toEqual({ ex1: { symbol: 'XAUUSD', tf: 'H1' } })
    expect(p.chartType).toBe('candle_solid')
    expect(p.indicators).toEqual([{ name: 'MA', params: [5, 10] }])
  })
})
