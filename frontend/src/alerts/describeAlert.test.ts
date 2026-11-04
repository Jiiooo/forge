import { describe, expect, it } from 'vitest'
import type { AlertRow, Mt5AlertRef } from '../api'
import { describeAlert, isLegacyIndicator } from './alertLines'

const row = (ref: Mt5AlertRef | AlertRow['ref'], cond: AlertRow['cond'] = 'cross'): AlertRow => ({
  id: 'a', account_id: 'x', symbol: 'XAUUSD', cond, price: 0, ref_side: 1, message: '', kind: 'indicator', ref,
  status: 'active', version: 1, created_at: 0, updated_at: 0, fired_at: null, fired_price: null,
})
const macd = { fast: 12, slow: 26, signal: 9, price: 'CLOSE' }

describe('describeAlert (T8B-1)', () => {
  it('cross_buffer pada indikator yang sama', () => {
    expect(describeAlert(row({ type: 'MT5_MACD', inputs: macd, tf: 'H1', buffer: 'MAIN', op: 'cross_buffer', other: { buffer: 'SIGNAL' } }, 'up')))
      .toBe('MACD(12,26,9) MACD memotong Signal ke atas · H1')
  })
  it('cross_buffer ke indikator MT5 lain', () => {
    const d = describeAlert(row({
      type: 'MT5_MA', inputs: { period: 9, shift: 0, method: 'SMA', price: 'CLOSE' }, tf: 'M15', buffer: 'MA', op: 'cross_buffer',
      other: { type: 'MT5_MA', inputs: { period: 21, shift: 0, method: 'SMA', price: 'CLOSE' }, buffer: 'MA' },
    }))
    expect(d).toBe('MA(9,0) memotong MA(21,0) · M15')
  })
  it('cross_value', () => {
    expect(describeAlert(row({ type: 'MT5_RSI', inputs: { period: 14, price: 'CLOSE' }, tf: 'M15', buffer: 'RSI', op: 'cross_value', value: 70 }, 'down')))
      .toBe('RSI(14) melewati 70 ke bawah · M15')
  })
  it('color_change dan direction_change', () => {
    expect(describeAlert(row({ type: 'MT5_AO', inputs: {}, tf: 'H1', buffer: 'AO', op: 'color_change', color: 0 }))).toBe('AO berubah ke warna 1 · H1')
    expect(describeAlert(row({ type: 'MT5_MA', inputs: { period: 21, shift: 0, method: 'SMA', price: 'CLOSE' }, tf: 'H4', buffer: 'MA', op: 'direction_change' }, 'up')))
      .toBe('MA(21,0) berbalik naik · H4')
  })
  it('alert lama tetap dideskripsikan dan ditandai lama', () => {
    const old = row({ ind: 'rsi', n: 14, tf: 'H1', value: 30 }, 'down')
    expect(describeAlert(old)).toBe('RSI(14) H1 < 30')
    expect(isLegacyIndicator(old)).toBe(true)
    expect(isLegacyIndicator(row({ type: 'MT5_AO', inputs: {}, tf: 'H1', buffer: 'AO', op: 'color_change', color: 0 }))).toBe(false)
  })
})
