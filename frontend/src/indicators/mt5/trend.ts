import type { Bar, BufferDef, IndicatorSpec, Inputs, Series } from './types'
import { appliedPrice, ema, horizonOf, intIn, floatIn, ma, methodIn, num, priceIn, shiftIn, shiftSeries, sma, str, type MaMethod, type PriceKind } from './common'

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

const nulls = (n: number): Series => new Array(n).fill(null)
const priceOf = (bars: Bar[], i: Inputs): number[] => appliedPrice(bars, str(i, 'price') as PriceKind)
const shiftOf = (i: Inputs): number => horizonOf(num(i, 'shift'))

export const MT5_AMA: IndicatorSpec = {
  type: 'MT5_AMA', label: 'Adaptive Moving Average', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode AMA', 9), intIn('fast', 'EMA cepat', 2), intIn('slow', 'EMA lambat', 30), shiftIn('shift', 'Shift'), priceIn('CLOSE')],
  buffers: [{ key: 'AMA', label: 'AMA', color: '#ef5350', width: 1, style: 'line' }],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const p = num(i, 'period'), px = priceOf(bars, i), n = px.length
    const fastSc = 2 / (num(i, 'fast') + 1), slowSc = 2 / (num(i, 'slow') + 1)
    const out = nulls(n)
    if (n > p) {
      let prev = px[p - 1]                       // bibit: harga bar ke-p
      for (let t = p; t < n; t++) {
        let noise = 0
        for (let k = 0; k < p; k++) noise += Math.abs(px[t - k] - px[t - k - 1])
        const er = noise === 0 ? 0 : Math.abs(px[t] - px[t - p]) / noise
        const sc = (er * (fastSc - slowSc) + slowSc) ** 2
        prev = prev + sc * (px[t] - prev)
        out[t] = prev
      }
    }
    return { AMA: shiftSeries(out, num(i, 'shift'), shiftOf(i)) }
  },
}

/** Pergerakan terarah per bar (+DM, -DM, TR) sesuai ADX MT5. */
function dm(bars: Bar[], t: number): { pdm: number; ndm: number; tr: number } {
  let pdm = bars[t].h - bars[t - 1].h, ndm = bars[t - 1].l - bars[t].l
  if (pdm < 0) pdm = 0
  if (ndm < 0) ndm = 0
  if (pdm > ndm) ndm = 0
  else if (pdm < ndm) pdm = 0
  else { pdm = 0; ndm = 0 }
  const tr = Math.max(bars[t].h - bars[t].l, Math.abs(bars[t].h - bars[t - 1].c), Math.abs(bars[t].l - bars[t - 1].c))
  return { pdm, ndm, tr }
}

const ADX_BUFFERS: BufferDef[] = [
  { key: 'MAIN', label: 'ADX', color: '#2962ff', width: 1, style: 'line' },
  { key: 'PLUSDI', label: '+DI', color: '#26a69a', width: 1, style: 'line' },
  { key: 'MINUSDI', label: '-DI', color: '#ef5350', width: 1, style: 'line' },
]

export const MT5_ADX: IndicatorSpec = {
  type: 'MT5_ADX', label: 'Average Directional Movement Index', group: 'trend', pane: 'sub', precision: 2,
  inputs: [intIn('period', 'Periode', 14)],
  buffers: ADX_BUFFERS,
  compute(bars, i) {
    // ADX MT5: DI per bar dihaluskan EMA (alfa 2/(p+1)), DX dihaluskan EMA lagi; bibit 0
    const p = num(i, 'period'), n = bars.length, k = 2 / (1 + p)
    const main = nulls(n), pl = nulls(n), mi = nulls(n)
    let pd = 0, nd = 0, adx = 0
    for (let t = 1; t < n; t++) {
      const { pdm, ndm, tr } = dm(bars, t)
      const rp = tr !== 0 ? (100 * pdm) / tr : 0, rn = tr !== 0 ? (100 * ndm) / tr : 0
      pd = rp * k + pd * (1 - k)
      nd = rn * k + nd * (1 - k)
      const s = pd + nd
      const dx = s !== 0 ? 100 * Math.abs((pd - nd) / s) : 0
      adx = dx * k + adx * (1 - k)
      pl[t] = pd; mi[t] = nd; main[t] = adx
    }
    return { MAIN: main, PLUSDI: pl, MINUSDI: mi }
  },
}

export const MT5_ADXW: IndicatorSpec = {
  type: 'MT5_ADXW', label: 'ADX by Welles Wilder', group: 'trend', pane: 'sub', precision: 2,
  inputs: [intIn('period', 'Periode', 14)],
  buffers: ADX_BUFFERS,
  compute(bars, i) {
    // Wilder: jumlah terhaluskan s = s - s/p + x untuk +DM, -DM, TR; ADXW = rata-rata Wilder dari DX
    const p = num(i, 'period'), n = bars.length
    const main = nulls(n), pl = nulls(n), mi = nulls(n)
    let ps = 0, ns = 0, ts = 0, adx = 0
    for (let t = 1; t < n; t++) {
      const { pdm, ndm, tr } = dm(bars, t)
      if (t <= p) { ps += pdm; ns += ndm; ts += tr }
      else { ps = ps - ps / p + pdm; ns = ns - ns / p + ndm; ts = ts - ts / p + tr }
      const pdi = ts !== 0 ? (100 * ps) / ts : 0, ndi = ts !== 0 ? (100 * ns) / ts : 0
      const s = pdi + ndi
      const dx = s !== 0 ? (100 * Math.abs(pdi - ndi)) / s : 0
      if (t <= p) adx += dx / p
      else adx = ((p - 1) * adx + dx) / p
      pl[t] = pdi; mi[t] = ndi; main[t] = adx
    }
    return { MAIN: main, PLUSDI: pl, MINUSDI: mi }
  },
}

export const MT5_DEMA: IndicatorSpec = {
  type: 'MT5_DEMA', label: 'Double Exponential Moving Average', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode', 14), shiftIn('shift', 'Shift'), priceIn('CLOSE')],
  buffers: [{ key: 'DEMA', label: 'DEMA', color: '#ef5350', width: 1, style: 'line' }],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const e1 = ema(priceOf(bars, i), num(i, 'period')), e2 = ema(e1, num(i, 'period'))
    const v: Series = e1.map((x, t) => (x === null || e2[t] === null ? null : 2 * x - (e2[t] as number)))
    return { DEMA: shiftSeries(v, num(i, 'shift'), shiftOf(i)) }
  },
}

export const MT5_TEMA: IndicatorSpec = {
  type: 'MT5_TEMA', label: 'Triple Exponential Moving Average', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode', 14), shiftIn('shift', 'Shift'), priceIn('CLOSE')],
  buffers: [{ key: 'TEMA', label: 'TEMA', color: '#ef5350', width: 1, style: 'line' }],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const p = num(i, 'period')
    const e1 = ema(priceOf(bars, i), p), e2 = ema(e1, p), e3 = ema(e2, p)
    const v: Series = e1.map((x, t) => (x === null || e2[t] === null || e3[t] === null ? null : 3 * x - 3 * (e2[t] as number) + (e3[t] as number)))
    return { TEMA: shiftSeries(v, num(i, 'shift'), shiftOf(i)) }
  },
}

export const MT5_ENVELOPES: IndicatorSpec = {
  type: 'MT5_ENVELOPES', label: 'Envelopes', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode', 14), shiftIn('shift', 'Shift'), methodIn('SMA'), priceIn('CLOSE'), floatIn('deviation', 'Deviasi %', 0.1, 0.001, 100)],
  buffers: [
    { key: 'UPPER', label: 'Upper', color: '#2962ff', width: 1, style: 'line' },
    { key: 'LOWER', label: 'Lower', color: '#2962ff', width: 1, style: 'line' },
  ],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const m = ma(priceOf(bars, i), num(i, 'period'), str(i, 'method') as MaMethod)
    const d = num(i, 'deviation') / 100, sh = num(i, 'shift'), h = shiftOf(i)
    return {
      UPPER: shiftSeries(m.map((x) => (x === null ? null : x * (1 + d))), sh, h),
      LOWER: shiftSeries(m.map((x) => (x === null ? null : x * (1 - d))), sh, h),
    }
  },
}

export const MT5_FRAMA: IndicatorSpec = {
  type: 'MT5_FRAMA', label: 'Fractal Adaptive Moving Average', group: 'trend', pane: 'main',
  inputs: [intIn('period', 'Periode', 14), shiftIn('shift', 'Shift'), priceIn('CLOSE')],
  buffers: [{ key: 'FRAMA', label: 'FrAMA', color: '#ef5350', width: 1, style: 'line' }],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const p = num(i, 'period'), px = priceOf(bars, i), n = px.length
    const out = nulls(n)
    const range = (end: number, len: number): number => {
      let h = -Infinity, l = Infinity
      for (let k = 0; k < len; k++) { if (bars[end - k].h > h) h = bars[end - k].h; if (bars[end - k].l < l) l = bars[end - k].l }
      return h - l
    }
    // diukur dari data emas: N1 = rentang `period` bar terakhir, N2 = `period` bar sebelumnya, N3 = 2×`period` bar (bukan setengah-setengah)
    let prev = px[0], d = 1
    for (let t = 0; t < n; t++) {
      if (t < 2 * p - 1) { prev = px[t]; out[t] = prev; continue }
      const n1 = range(t, p) / p, n2 = range(t - p, p) / p, n3 = range(t, 2 * p) / (2 * p)
      if (n1 > 0 && n2 > 0 && n3 > 0) d = (Math.log(n1 + n2) - Math.log(n3)) / Math.LN2
      let a = Math.exp(-4.6 * (d - 1))
      if (a < 0.01) a = 0.01
      if (a > 1) a = 1
      prev = a * px[t] + (1 - a) * prev
      out[t] = prev
    }
    return { FRAMA: shiftSeries(out, num(i, 'shift'), shiftOf(i)) }
  },
}

export const MT5_VIDYA: IndicatorSpec = {
  type: 'MT5_VIDYA', label: 'Variable Index Dynamic Average', group: 'trend', pane: 'main',
  inputs: [intIn('cmo', 'Periode CMO', 9), intIn('ema', 'Periode EMA', 12), shiftIn('shift', 'Shift'), priceIn('CLOSE')],
  buffers: [{ key: 'VIDYA', label: 'VIDYA', color: '#ef5350', width: 1, style: 'line' }],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const c = num(i, 'cmo'), px = priceOf(bars, i), n = px.length, alpha = 2 / (num(i, 'ema') + 1)
    const out = nulls(n)
    if (n > c) {
      let prev = px[c - 1]
      out[c - 1] = prev
      for (let t = c; t < n; t++) {
        let up = 0, dn = 0
        for (let k = 0; k < c; k++) { const d = px[t - k] - px[t - k - 1]; if (d > 0) up += d; else dn -= d }
        const cmo = up + dn === 0 ? 0 : Math.abs((up - dn) / (up + dn))
        prev = px[t] * alpha * cmo + prev * (1 - alpha * cmo)
        out[t] = prev
      }
    }
    return { VIDYA: shiftSeries(out, num(i, 'shift'), shiftOf(i)) }
  },
}

export const MT5_STDDEV: IndicatorSpec = {
  type: 'MT5_STDDEV', label: 'Standard Deviation', group: 'trend', pane: 'sub', precision: 6,
  inputs: [intIn('period', 'Periode', 20), shiftIn('shift', 'Shift'), methodIn('SMA'), priceIn('CLOSE')],
  buffers: [{ key: 'STDDEV', label: 'StdDev', color: '#20b2aa', width: 1, style: 'line' }],
  horizon: (i) => shiftOf(i),
  compute(bars, i) {
    const p = num(i, 'period'), px = priceOf(bars, i)
    const m = ma(px, p, str(i, 'method') as MaMethod)
    const out = nulls(px.length)
    for (let t = p - 1; t < px.length; t++) {
      if (m[t] === null) continue
      let s = 0
      for (let k = 0; k < p; k++) { const d = px[t - k] - (m[t] as number); s += d * d }
      out[t] = Math.sqrt(s / p)
    }
    return { STDDEV: shiftSeries(out, num(i, 'shift'), shiftOf(i)) }
  },
}

export const MT5_SAR: IndicatorSpec = {
  type: 'MT5_SAR', label: 'Parabolic SAR', group: 'trend', pane: 'main',
  inputs: [floatIn('step', 'Step', 0.02, 0.0001, 1), floatIn('maximum', 'Maksimum', 0.2, 0.0001, 5)],
  buffers: [{ key: 'SAR', label: 'SAR', color: '#2962ff', width: 1, style: 'dots' }],
  compute(bars, i) {
    const step = num(i, 'step'), max = num(i, 'maximum'), n = bars.length
    const out = nulls(n)
    if (n < 2) return { SAR: out }
    // arah awal: bar ke-2 menutup di atas bar ke-1 → naik
    let long = bars[1].c >= bars[0].c
    let ep = long ? bars[1].h : bars[1].l
    let sar = long ? bars[0].l : bars[0].h
    let af = step
    out[1] = sar
    for (let t = 2; t < n; t++) {
      // diukur dari data emas: reversal bila SAR yang sudah di-klem (ke low/high dua bar sebelumnya) ATAU SAR bar sebelumnya
      // melewati ekstrem bar ini; SAR reversal = EP (ekstrem tren sebelumnya), AF kembali ke step
      const adv = sar + af * (ep - sar)
      const cl = long ? Math.min(adv, bars[t - 1].l, bars[t - 2].l) : Math.max(adv, bars[t - 1].h, bars[t - 2].h)
      const crossed = (v: number): boolean => (long ? v > bars[t].l : v < bars[t].h)
      if (crossed(cl) || crossed(sar)) {
        long = !long; sar = ep; ep = long ? bars[t].h : bars[t].l; af = step
      } else {
        sar = cl
        if (long ? bars[t].h > ep : bars[t].l < ep) { ep = long ? bars[t].h : bars[t].l; af = Math.min(af + step, max) }
      }
      out[t] = sar
    }
    return { SAR: out }
  },
}
