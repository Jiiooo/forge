import type { Bar, IndicatorSpec, Series } from './types'
import { appliedPrice, horizonOf, intIn, floatIn, ma, methodIn, num, priceIn, shiftIn, shiftSeries, sma, str, type MaMethod, type PriceKind } from './common'

export const MT5_MA: IndicatorSpec = {
  type: 'MT5_MA', label: 'Moving Average', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode', 14), shiftIn('shift', 'Shift'), methodIn('SMA'), priceIn('CLOSE')],
  buffers: [{ key: 'MA', label: 'MA', color: '#ef5350', width: 1, style: 'line' }],
  horizon: (i) => horizonOf(num(i, 'shift')),
  compute(bars: Bar[], i) {
    const v = ma(appliedPrice(bars, str(i, 'price') as PriceKind), num(i, 'period'), str(i, 'method') as MaMethod)
    return { MA: shiftSeries(v, num(i, 'shift'), horizonOf(num(i, 'shift'))) }
  },
}

export const MT5_BANDS: IndicatorSpec = {
  type: 'MT5_BANDS', label: 'Bollinger Bands', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode', 20), shiftIn('shift', 'Shift'), floatIn('deviation', 'Deviasi', 2, 0.001, 100), priceIn('CLOSE')],
  buffers: [
    { key: 'BASE', label: 'Base', color: '#20b2aa', width: 1, style: 'line' },
    { key: 'UPPER', label: 'Upper', color: '#20b2aa', width: 1, style: 'line' },
    { key: 'LOWER', label: 'Lower', color: '#20b2aa', width: 1, style: 'line' },
  ],
  horizon: (i) => horizonOf(num(i, 'shift')),
  compute(bars, i) {
    const p = num(i, 'period'), dev = num(i, 'deviation')
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const base = sma(px, p)
    const up: Series = new Array(px.length).fill(null), lo: Series = new Array(px.length).fill(null)
    for (let t = p - 1; t < px.length; t++) {
      const m = base[t] as number
      let s = 0
      for (let k = 0; k < p; k++) { const d = px[t - k] - m; s += d * d }
      const sd = Math.sqrt(s / p)
      up[t] = m + dev * sd
      lo[t] = m - dev * sd
    }
    const h = horizonOf(num(i, 'shift')), sh = num(i, 'shift')
    return { BASE: shiftSeries(base, sh, h), UPPER: shiftSeries(up, sh, h), LOWER: shiftSeries(lo, sh, h) }
  },
}

function highLow(bars: Bar[], p: number): { hi: Series; lo: Series } {
  const hi: Series = new Array(bars.length).fill(null), lo: Series = new Array(bars.length).fill(null)
  for (let t = p - 1; t < bars.length; t++) {
    let h = -Infinity, l = Infinity
    for (let k = 0; k < p; k++) { if (bars[t - k].h > h) h = bars[t - k].h; if (bars[t - k].l < l) l = bars[t - k].l }
    hi[t] = h; lo[t] = l
  }
  return { hi, lo }
}

export const MT5_ICHIMOKU: IndicatorSpec = {
  type: 'MT5_ICHIMOKU', label: 'Ichimoku Kinko Hyo', group: 'trend', pane: 'main',
  inputs: [intIn('tenkan', 'Tenkan-sen', 9), intIn('kijun', 'Kijun-sen', 26), intIn('senkouB', 'Senkou Span B', 52)],
  buffers: [
    { key: 'TENKAN', label: 'Tenkan-sen', color: '#ef5350', width: 1, style: 'line' },
    { key: 'KIJUN', label: 'Kijun-sen', color: '#2962ff', width: 1, style: 'line' },
    { key: 'SENKOUA', label: 'Senkou Span A', color: '#f4a460', width: 1, style: 'line' },
    { key: 'SENKOUB', label: 'Senkou Span B', color: '#b39ddb', width: 1, style: 'line' },
    { key: 'CHIKOU', label: 'Chikou Span', color: '#00e676', width: 1, style: 'line' },
  ],
  // shift Senkou = +kijun (ke masa depan), Chikou = -kijun (ke masa lalu); bukan input terpisah di MT5
  horizon: (i) => num(i, 'kijun'),
  compute(bars, i) {
    const tp = num(i, 'tenkan'), kp = num(i, 'kijun'), sp = num(i, 'senkouB')
    const t = highLow(bars, tp), k = highLow(bars, kp), s = highLow(bars, sp)
    const n = bars.length
    const mid = (a: Series, b: Series): Series => a.map((x, j) => (x === null ? null : (x + (b[j] as number)) / 2))
    const tenkan = mid(t.hi, t.lo), kijun = mid(k.hi, k.lo)
    const senA: Series = tenkan.map((x, j) => (x === null || kijun[j] === null ? null : (x + (kijun[j] as number)) / 2))
    const senB = mid(s.hi, s.lo)
    const chikou: Series = bars.map((b) => b.c)
    return {
      TENKAN: shiftSeries(tenkan, 0, kp), KIJUN: shiftSeries(kijun, 0, kp),
      SENKOUA: shiftSeries(senA, kp, kp), SENKOUB: shiftSeries(senB, kp, kp),
      CHIKOU: shiftSeries(chikou, -kp, kp).map((x, j) => (j < n ? x : null)),
    }
  },
}
