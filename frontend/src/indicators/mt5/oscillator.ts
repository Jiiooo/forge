import type { Bar, IndicatorSpec, Series } from './types'
import { VOLUME_TYPES } from './types'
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

const nulls = (n: number): Series => new Array(n).fill(null)
const sub = (a: Series, b: Series): Series => a.map((x, t) => (x === null || b[t] === null ? null : x - (b[t] as number)))

export const MT5_BEARS: IndicatorSpec = {
  type: 'MT5_BEARS', label: 'Bears Power', group: 'oscillator', pane: 'sub', precision: 5,
  inputs: [intIn('period', 'Periode', 13)],
  buffers: [{ key: 'BEARS', label: 'Bears', color: '#808080', width: 2, style: 'histogram' }],
  compute(bars, i) {
    const e = ema(bars.map((b) => b.c), num(i, 'period'))
    return { BEARS: bars.map((b, t) => (e[t] === null ? null : b.l - (e[t] as number))) }
  },
}

export const MT5_BULLS: IndicatorSpec = {
  type: 'MT5_BULLS', label: 'Bulls Power', group: 'oscillator', pane: 'sub', precision: 5,
  inputs: [intIn('period', 'Periode', 13)],
  buffers: [{ key: 'BULLS', label: 'Bulls', color: '#808080', width: 2, style: 'histogram' }],
  compute(bars, i) {
    const e = ema(bars.map((b) => b.c), num(i, 'period'))
    return { BULLS: bars.map((b, t) => (e[t] === null ? null : b.h - (e[t] as number))) }
  },
}

/** Accumulation/Distribution kumulatif (dipakai AD dan Chaikin); Real dihitung sebagai Tick (keputusan T7B-1). */
export function accDist(bars: Bar[]): number[] {
  let acc = 0
  return bars.map((b) => {
    const r = b.h - b.l
    if (r !== 0) acc += (((b.c - b.l) - (b.h - b.c)) / r) * b.v
    return acc
  })
}

export const MT5_CHAIKIN: IndicatorSpec = {
  type: 'MT5_CHAIKIN', label: 'Chaikin Oscillator', group: 'oscillator', pane: 'sub', precision: 0,
  inputs: [intIn('fast', 'MA cepat', 3), intIn('slow', 'MA lambat', 10), methodIn('EMA'),
    { key: 'volume', label: 'Volume', type: 'enum', default: 'TICK', options: VOLUME_TYPES }],
  buffers: [{ key: 'CHAIKIN', label: 'Chaikin', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const ad = accDist(bars)
    const m = str(i, 'method') as MaMethod
    return { CHAIKIN: sub(ma(ad, num(i, 'fast'), m), ma(ad, num(i, 'slow'), m)) }
  },
}

export const MT5_CCI: IndicatorSpec = {
  type: 'MT5_CCI', label: 'Commodity Channel Index', group: 'oscillator', pane: 'sub', levels: [-100, 100], precision: 2,
  inputs: [intIn('period', 'Periode', 14), priceIn('TYPICAL')],
  buffers: [{ key: 'CCI', label: 'CCI', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const p = num(i, 'period')
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const out = nulls(px.length)
    for (let t = p - 1; t < px.length; t++) {
      let s = 0
      for (let k = 0; k < p; k++) s += px[t - k]
      const m = s / p                    // jumlah langsung per jendela (bukan jumlah berjalan) seperti MT5
      let d = 0
      for (let k = 0; k < p; k++) d += Math.abs(px[t - k] - m)
      d *= 0.015 / p
      out[t] = d === 0 ? 0 : (px[t] - m) / d
    }
    return { CCI: out }
  },
}

export const MT5_DEMARKER: IndicatorSpec = {
  type: 'MT5_DEMARKER', label: 'DeMarker', group: 'oscillator', pane: 'sub', levels: [0.3, 0.7], precision: 3,
  inputs: [intIn('period', 'Periode', 14)],
  buffers: [{ key: 'DEMARKER', label: 'DeMarker', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const n = bars.length
    const mx = nulls(n), mn = nulls(n)
    for (let t = 1; t < n; t++) {
      mx[t] = bars[t].h > bars[t - 1].h ? bars[t].h - bars[t - 1].h : 0
      mn[t] = bars[t].l < bars[t - 1].l ? bars[t - 1].l - bars[t].l : 0
    }
    const a = sma(mx, num(i, 'period')), b = sma(mn, num(i, 'period'))
    return { DEMARKER: a.map((x, t) => (x === null ? null : x + (b[t] as number) === 0 ? 0 : x / (x + (b[t] as number)))) }
  },
}

export const MT5_FORCE: IndicatorSpec = {
  type: 'MT5_FORCE', label: 'Force Index', group: 'oscillator', pane: 'sub', precision: 2,
  inputs: [intIn('period', 'Periode', 13), methodIn('SMA'), { key: 'volume', label: 'Volume', type: 'enum', default: 'TICK', options: VOLUME_TYPES }],
  buffers: [{ key: 'FORCE', label: 'Force', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const m = ma(bars.map((b) => b.c), num(i, 'period'), str(i, 'method') as MaMethod)
    return { FORCE: m.map((x, t) => (x === null || t === 0 || m[t - 1] === null ? null : bars[t].v * (x - (m[t - 1] as number)))) }
  },
}

export const MT5_MOMENTUM: IndicatorSpec = {
  type: 'MT5_MOMENTUM', label: 'Momentum', group: 'oscillator', pane: 'sub', levels: [100], precision: 3,
  inputs: [intIn('period', 'Periode', 14), priceIn('CLOSE')],
  buffers: [{ key: 'MOMENTUM', label: 'Momentum', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const p = num(i, 'period')
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    return { MOMENTUM: px.map((x, t) => (t < p ? null : (x / px[t - p]) * 100)) }
  },
}

export const MT5_OSMA: IndicatorSpec = {
  type: 'MT5_OSMA', label: 'OsMA (Moving Average of Oscillator)', group: 'oscillator', pane: 'sub', precision: 5,
  inputs: [intIn('fast', 'EMA cepat', 12), intIn('slow', 'EMA lambat', 26), intIn('signal', 'SMA sinyal', 9), priceIn('CLOSE')],
  buffers: [{ key: 'OSMA', label: 'OsMA', color: '#808080', width: 2, style: 'histogram' }],
  compute(bars, i) {
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const main = sub(ema(px, num(i, 'fast')), ema(px, num(i, 'slow')))
    return { OSMA: sub(main, sma(main, num(i, 'signal'))) }
  },
}

export const MT5_RVI: IndicatorSpec = {
  type: 'MT5_RVI', label: 'Relative Vigor Index', group: 'oscillator', pane: 'sub', precision: 4,
  inputs: [intIn('period', 'Periode', 10)],
  buffers: [
    { key: 'MAIN', label: 'RVI', color: '#20b2aa', width: 1, style: 'line' },
    { key: 'SIGNAL', label: 'Signal', color: '#ef5350', width: 1, style: 'line' },
  ],
  compute(bars, i) {
    const n = bars.length, p = num(i, 'period')
    const nu = nulls(n), de = nulls(n)
    for (let t = 3; t < n; t++) {
      const b = [bars[t], bars[t - 1], bars[t - 2], bars[t - 3]]
      nu[t] = ((b[0].c - b[0].o) + 2 * (b[1].c - b[1].o) + 2 * (b[2].c - b[2].o) + (b[3].c - b[3].o)) / 6
      de[t] = ((b[0].h - b[0].l) + 2 * (b[1].h - b[1].l) + 2 * (b[2].h - b[2].l) + (b[3].h - b[3].l)) / 6
    }
    const a = sma(nu, p), d = sma(de, p)
    const main: Series = a.map((x, t) => (x === null ? null : (d[t] as number) === 0 ? x : x / (d[t] as number)))
    const sig = nulls(n)
    for (let t = 3; t < n; t++) {
      if (main[t] !== null && main[t - 1] !== null && main[t - 2] !== null && main[t - 3] !== null) {
        sig[t] = ((main[t] as number) + 2 * (main[t - 1] as number) + 2 * (main[t - 2] as number) + (main[t - 3] as number)) / 6
      }
    }
    return { MAIN: main, SIGNAL: sig }
  },
}

export const MT5_TRIX: IndicatorSpec = {
  type: 'MT5_TRIX', label: 'Triple Exponential Average', group: 'oscillator', pane: 'sub', precision: 6,
  inputs: [intIn('period', 'Periode', 14), priceIn('CLOSE')],
  buffers: [{ key: 'TRIX', label: 'TRIX', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const p = num(i, 'period')
    const e3 = ema(ema(ema(appliedPrice(bars, str(i, 'price') as PriceKind), p), p), p)
    return { TRIX: e3.map((x, t) => (x === null || t === 0 || e3[t - 1] === null ? null : (x - (e3[t - 1] as number)) / (e3[t - 1] as number))) }
  },
}

export const MT5_WPR: IndicatorSpec = {
  type: 'MT5_WPR', label: "Williams' Percent Range", group: 'oscillator', pane: 'sub', levels: [-20, -80], precision: 2,
  inputs: [intIn('period', 'Periode', 14)],
  buffers: [{ key: 'WPR', label: '%R', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const p = num(i, 'period')
    const out = nulls(bars.length)
    for (let t = p - 1; t < bars.length; t++) {
      let h = -Infinity, l = Infinity
      for (let k = 0; k < p; k++) { if (bars[t - k].h > h) h = bars[t - k].h; if (bars[t - k].l < l) l = bars[t - k].l }
      out[t] = h === l ? 0 : (-100 * (h - bars[t].c)) / (h - l)
    }
    return { WPR: out }
  },
}
