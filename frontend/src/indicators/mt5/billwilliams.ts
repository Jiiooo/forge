import type { Bar, IndicatorSpec, Inputs, Series } from './types'
import { VOLUME_TYPES } from './types'
import { appliedPrice, horizonOf, intIn, ma, methodIn, num, priceIn, shiftIn, shiftSeries, sma, str, type MaMethod, type PriceKind } from './common'

export const MT5_ALLIGATOR: IndicatorSpec = {
  type: 'MT5_ALLIGATOR', label: 'Alligator', group: 'billwilliams', pane: 'main',
  inputs: [
    intIn('jawPeriod', 'Jaw periode', 13), shiftIn('jawShift', 'Jaw shift', 8),
    intIn('teethPeriod', 'Teeth periode', 8), shiftIn('teethShift', 'Teeth shift', 5),
    intIn('lipsPeriod', 'Lips periode', 5), shiftIn('lipsShift', 'Lips shift', 3),
    methodIn('SMMA'), priceIn('MEDIAN'),
  ],
  buffers: [
    { key: 'JAW', label: 'Jaw', color: '#2962ff', width: 1, style: 'line' },
    { key: 'TEETH', label: 'Teeth', color: '#ef5350', width: 1, style: 'line' },
    { key: 'LIPS', label: 'Lips', color: '#00e676', width: 1, style: 'line' },
  ],
  horizon: (i) => horizonOf(num(i, 'jawShift'), num(i, 'teethShift'), num(i, 'lipsShift')),
  compute(bars, i) {
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const m = str(i, 'method') as MaMethod
    const h = horizonOf(num(i, 'jawShift'), num(i, 'teethShift'), num(i, 'lipsShift'))
    return {
      JAW: shiftSeries(ma(px, num(i, 'jawPeriod'), m), num(i, 'jawShift'), h),
      TEETH: shiftSeries(ma(px, num(i, 'teethPeriod'), m), num(i, 'teethShift'), h),
      LIPS: shiftSeries(ma(px, num(i, 'lipsPeriod'), m), num(i, 'lipsShift'), h),
    }
  },
}

const nulls = (n: number): Series => new Array(n).fill(null)

/** Warna 0/1 dari perubahan nilai: naik → upIs, turun → 1 - upIs, sama → warna sebelumnya (pola Volumes). */
function colorByChange(v: Series, upIs: 0 | 1 = 0): Series {
  const out: Series = nulls(v.length)
  let last = 0
  for (let t = 0; t < v.length; t++) {
    if (v[t] === null) continue
    const p = t > 0 ? v[t - 1] : null
    if (p !== null) last = (v[t] as number) > p ? upIs : (v[t] as number) < p ? 1 - upIs : last
    out[t] = last
  }
  return out
}

const aoOf = (bars: Bar[]): Series => {
  const m = bars.map((b) => (b.h + b.l) / 2)
  const a = sma(m, 5), b = sma(m, 34)
  return a.map((x, t) => (x === null || b[t] === null ? null : x - (b[t] as number)))
}

export const MT5_AO: IndicatorSpec = {
  type: 'MT5_AO', label: 'Awesome Oscillator', group: 'billwilliams', pane: 'sub', precision: 5,
  inputs: [],
  buffers: [
    { key: 'AO', label: 'AO', color: '#26a69a', width: 2, style: 'histogram', colorFrom: 'COLOR', palette: ['#26a69a', '#ef5350'] },
    { key: 'COLOR', label: 'Warna', color: '#000000', width: 1, style: 'none' },
  ],
  compute(bars) {
    const ao = aoOf(bars)
    return { AO: ao, COLOR: colorByChange(ao) }
  },
}

export const MT5_AC: IndicatorSpec = {
  type: 'MT5_AC', label: 'Accelerator Oscillator', group: 'billwilliams', pane: 'sub', precision: 5,
  inputs: [],
  buffers: [
    { key: 'AC', label: 'AC', color: '#26a69a', width: 2, style: 'histogram', colorFrom: 'COLOR', palette: ['#26a69a', '#ef5350'] },
    { key: 'COLOR', label: 'Warna', color: '#000000', width: 1, style: 'none' },
  ],
  compute(bars) {
    const ao = aoOf(bars)
    const s = sma(ao, 5)
    const ac: Series = ao.map((x, t) => (x === null || s[t] === null ? null : x - (s[t] as number)))
    return { AC: ac, COLOR: colorByChange(ac) }
  },
}

export const MT5_FRACTALS: IndicatorSpec = {
  type: 'MT5_FRACTALS', label: 'Fractals', group: 'billwilliams', pane: 'main',
  inputs: [],
  buffers: [
    { key: 'UPPER', label: 'Upper', color: '#808080', width: 1, style: 'arrow', arrow: 'up' },
    { key: 'LOWER', label: 'Lower', color: '#808080', width: 1, style: 'arrow', arrow: 'down' },
  ],
  compute(bars) {
    const n = bars.length
    const up = nulls(n), lo = nulls(n)
    // sisi kiri memakai >= / <= (diukur dari data emas), sisi kanan ketat; dua bar terakhir selalu kosong
    for (let t = 2; t < n - 2; t++) {
      const b = bars[t]
      if (b.h >= bars[t - 1].h && b.h >= bars[t - 2].h && b.h > bars[t + 1].h && b.h > bars[t + 2].h) up[t] = b.h
      if (b.l <= bars[t - 1].l && b.l <= bars[t - 2].l && b.l < bars[t + 1].l && b.l < bars[t + 2].l) lo[t] = b.l
    }
    return { UPPER: up, LOWER: lo }
  },
}

export const MT5_GATOR: IndicatorSpec = {
  type: 'MT5_GATOR', label: 'Gator Oscillator', group: 'billwilliams', pane: 'sub', precision: 5,
  inputs: [
    intIn('jawPeriod', 'Jaw periode', 13), shiftIn('jawShift', 'Jaw shift', 8),
    intIn('teethPeriod', 'Teeth periode', 8), shiftIn('teethShift', 'Teeth shift', 5),
    intIn('lipsPeriod', 'Lips periode', 5), shiftIn('lipsShift', 'Lips shift', 3),
    methodIn('SMMA'), priceIn('MEDIAN'),
  ],
  buffers: [
    { key: 'UPPER', label: 'Upper', color: '#26a69a', width: 2, style: 'histogram', colorFrom: 'UPPER_COLOR', palette: ['#26a69a', '#ef5350'] },
    { key: 'UPPER_COLOR', label: 'Warna atas', color: '#000000', width: 1, style: 'none' },
    { key: 'LOWER', label: 'Lower', color: '#26a69a', width: 2, style: 'histogram', colorFrom: 'LOWER_COLOR', palette: ['#26a69a', '#ef5350'] },
    { key: 'LOWER_COLOR', label: 'Warna bawah', color: '#000000', width: 1, style: 'none' },
  ],
  horizon: (i) => horizonOf(...gatorShifts(i)),
  compute(bars, i) {
    const px = appliedPrice(bars, str(i, 'price') as PriceKind)
    const m = str(i, 'method') as MaMethod
    const [js, ts, ls] = gatorShifts(i)
    const h = horizonOf(js, ts, ls)
    const jaw = shiftSeries(ma(px, num(i, 'jawPeriod'), m), js, h)
    const teeth = shiftSeries(ma(px, num(i, 'teethPeriod'), m), ts, h)
    const lips = shiftSeries(ma(px, num(i, 'lipsPeriod'), m), ls, h)
    const upper: Series = jaw.map((x, t) => (x === null || teeth[t] === null ? null : Math.abs(x - (teeth[t] as number))))
    const lower: Series = teeth.map((x, t) => (x === null || lips[t] === null ? null : -Math.abs(x - (lips[t] as number))))
    return { UPPER: upper, UPPER_COLOR: colorByChange(upper), LOWER: lower, LOWER_COLOR: colorByChange(lower, 1) }
  },
}

/**
 * Shift efektif Jaw/Teeth/Lips pada Gator. Dari data emas (bukan dokumentasi): selisih relatif sesuai input
 * (Jaw−Teeth = jawShift−teethShift, Teeth−Lips = teethShift−lipsShift), tetapi shift mutlak Teeth selalu 5,
 * apa pun input. Aturan: (5 + js − ts, 5, 5 − (ts − ls)).
 * Bukti (T7B-2a, ekspor GatorOnly EURUSD H1, 7 set; input shift → efektif):
 *   A (8,5,3)→(8,5,3)  B (13,8,5)→(10,5,2)  C (0,0,0)→(5,5,5)  D (8,5,3 EMA Close)→(8,5,3)
 *   E (12,7,1)→(10,5,−1)  F (3,8,5)→(0,5,2)  G (10,5,5)→(10,5,5)
 * Pencarian tak bergantung aturan: shift efektif diukur per set dari selisih MA terhadap buffer Gator MT5
 * (buffer Alligator MT5 sendiri memakai shift input apa adanya, jadi Gator ≠ Alligator pada shift mutlak).
 */
function gatorShifts(i: Inputs): [number, number, number] {
  const js = num(i, 'jawShift'), ts = num(i, 'teethShift'), ls = num(i, 'lipsShift')
  return [GATOR_TEETH_SHIFT + js - ts, GATOR_TEETH_SHIFT, GATOR_TEETH_SHIFT - (ts - ls)]
}
const GATOR_TEETH_SHIFT = 5

/** `_Point` simbol tidak ada di bar: dicari dari jumlah desimal terbanyak pada harga 500 bar terakhir (maks 8). */
export function pointOf(bars: Bar[]): number {
  let d = 0
  for (let t = Math.max(0, bars.length - 500); t < bars.length; t++) {
    for (const x of [bars[t].h, bars[t].l]) {
      while (d < 8 && Math.abs(x * 10 ** d - Math.round(x * 10 ** d)) > 1e-6) d++
    }
  }
  return 10 ** -d
}

export const MT5_BWMFI: IndicatorSpec = {
  type: 'MT5_BWMFI', label: 'Market Facilitation Index', group: 'billwilliams', pane: 'sub', yMin: 0, precision: 2,
  inputs: [{ key: 'volume', label: 'Volume', type: 'enum', default: 'TICK', options: VOLUME_TYPES }],
  buffers: [
    { key: 'BWMFI', label: 'BW MFI', color: '#26a69a', width: 2, style: 'histogram', colorFrom: 'COLOR',
      palette: ['#26a69a', '#8d6e63', '#2962ff', '#e91e63'] },
    { key: 'COLOR', label: 'Warna', color: '#000000', width: 1, style: 'none' },
  ],
  compute(bars) {
    const point = pointOf(bars)
    const mfi: Series = bars.map((b) => (b.v > 0 ? (b.h - b.l) / point / b.v : 0))
    const color: Series = nulls(bars.length)
    // arah MFI dan volume bertahan bila sama dengan bar sebelumnya (diukur dari data emas); awalnya naik
    let mUp = true, vUp = true
    for (let t = 1; t < bars.length; t++) {
      if ((mfi[t] as number) > (mfi[t - 1] as number)) mUp = true
      else if ((mfi[t] as number) < (mfi[t - 1] as number)) mUp = false
      if (bars[t].v > bars[t - 1].v) vUp = true
      else if (bars[t].v < bars[t - 1].v) vUp = false
      color[t] = mUp && vUp ? 0 : !mUp && !vUp ? 1 : mUp && !vUp ? 2 : 3
    }
    return { BWMFI: mfi, COLOR: color }
  },
}
