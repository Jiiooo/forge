import type { Bar, IndicatorSpec, Series } from './types'
import { appliedPrice, ema, intIn, ma, methodIn, num, priceIn, sma, str, type MaMethod, type PriceKind } from './common'

export const MT5_RSI: IndicatorSpec = {
  type: 'MT5_RSI', label: 'Relative Strength Index', group: 'oscillator', pane: 'sub', levels: [30, 70], precision: 2,
  inputs: [intIn('period', 'Periode', 14), priceIn('CLOSE')],
  buffers: [{ key: 'RSI', label: 'RSI', color: '#2962ff', width: 1, style: 'line' }],
  compute(bars, i) {
    const p = num(i, 'period')
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const out: Series = new Array(px.length).fill(null)
    if (px.length <= p) return { RSI: out }
    let up = 0, dn = 0
    for (let t = 1; t <= p; t++) { const d = px[t] - px[t - 1]; if (d > 0) up += d; else dn -= d }
    up /= p; dn /= p
    out[p] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn)
    for (let t = p + 1; t < px.length; t++) {
      const d = px[t] - px[t - 1]
      up = (up * (p - 1) + (d > 0 ? d : 0)) / p
      dn = (dn * (p - 1) + (d < 0 ? -d : 0)) / p
      out[t] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn)
    }
    return { RSI: out }
  },
}

export const MT5_MACD: IndicatorSpec = {
  type: 'MT5_MACD', label: 'MACD', group: 'oscillator', pane: 'sub',
  inputs: [intIn('fast', 'EMA cepat', 12), intIn('slow', 'EMA lambat', 26), intIn('signal', 'SMA sinyal', 9), priceIn('CLOSE')],
  buffers: [
    { key: 'MAIN', label: 'MACD', color: '#20b2aa', width: 2, style: 'histogram' },
    { key: 'SIGNAL', label: 'Signal', color: '#ef5350', width: 1, style: 'line' },
  ],
  compute(bars, i) {
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const f = ema(px, num(i, 'fast')), s = ema(px, num(i, 'slow'))
    const main: Series = px.map((_, t) => (f[t] === null || s[t] === null ? null : (f[t] as number) - (s[t] as number)))
    return { MAIN: main, SIGNAL: sma(main, num(i, 'signal')) }
  },
}

export const MT5_STOCH: IndicatorSpec = {
  type: 'MT5_STOCH', label: 'Stochastic Oscillator', group: 'oscillator', pane: 'sub', levels: [20, 80], precision: 2,
  inputs: [
    intIn('k', '%K', 5), intIn('d', '%D', 3), intIn('slowing', 'Slowing', 3), methodIn('SMA', 'method', 'Metode MA (%D)'),
    { key: 'field', label: 'Harga', type: 'enum', default: 'LOWHIGH', options: [
      { value: 'LOWHIGH', label: 'Low/High' }, { value: 'CLOSECLOSE', label: 'Close/Close' }] },
  ],
  buffers: [
    { key: 'MAIN', label: '%K', color: '#20b2aa', width: 1, style: 'line' },
    { key: 'SIGNAL', label: '%D', color: '#ef5350', width: 1, style: 'line' },
  ],
  compute(bars: Bar[], i) {
    const kp = num(i, 'k'), sl = num(i, 'slowing')
    const cc = str(i, 'field') === 'CLOSECLOSE'
    const n = bars.length
    const hi: Series = new Array(n).fill(null), lo: Series = new Array(n).fill(null)
    for (let t = kp - 1; t < n; t++) {
      let h = -Infinity, l = Infinity
      for (let k = 0; k < kp; k++) {
        const b = bars[t - k]
        const bh = cc ? b.c : b.h, bl = cc ? b.c : b.l
        if (bh > h) h = bh
        if (bl < l) l = bl
      }
      hi[t] = h; lo[t] = l
    }
    const main: Series = new Array(n).fill(null)
    for (let t = kp - 1 + sl - 1; t < n; t++) {
      let sumLow = 0, sumHigh = 0
      for (let k = 0; k < sl; k++) { sumLow += bars[t - k].c - (lo[t - k] as number); sumHigh += (hi[t - k] as number) - (lo[t - k] as number) }
      main[t] = sumHigh === 0 ? 100 : (sumLow / sumHigh) * 100
    }
    return { MAIN: main, SIGNAL: ma(main, num(i, 'd'), str(i, 'method') as MaMethod) }
  },
}

export const MT5_ATR: IndicatorSpec = {
  type: 'MT5_ATR', label: 'Average True Range', group: 'oscillator', pane: 'sub',
  inputs: [intIn('period', 'Periode', 14)],
  buffers: [{ key: 'ATR', label: 'ATR', color: '#2962ff', width: 1, style: 'line' }],
  compute(bars, i) {
    // ATR bawaan MT5 = SMA dari True Range (bukan Wilder); golden yang menentukan
    const tr: Series = bars.map((b, t) => (t === 0 ? null : Math.max(b.h, bars[t - 1].c) - Math.min(b.l, bars[t - 1].c)))
    return { ATR: sma(tr, num(i, 'period')) }
  },
}
