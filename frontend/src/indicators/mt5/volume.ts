import type { IndicatorSpec, Series } from './types'
import { VOLUME_TYPES } from './types'
import { accDist } from './oscillator'
import { appliedPrice, intIn, num } from './common'

const volumeIn = { key: 'volume', label: 'Volume', type: 'enum', default: 'TICK', options: VOLUME_TYPES } as const

export const MT5_VOLUMES: IndicatorSpec = {
  type: 'MT5_VOLUMES', label: 'Volumes', group: 'volume', pane: 'sub', yMin: 0, precision: 0,
  inputs: [{ key: 'volume', label: 'Volume', type: 'enum', default: 'TICK', options: VOLUME_TYPES }],
  buffers: [
    { key: 'VOLUMES', label: 'Volume', color: '#26a69a', width: 2, style: 'histogram', colorFrom: 'COLOR', palette: ['#26a69a', '#ef5350'] },
    { key: 'COLOR', label: 'Warna', color: '#000000', width: 1, style: 'none' },
  ],
  compute(bars, i) {
    // Real dihitung sebagai Tick bila bar belum punya `rv` (semua real_volume = 0 di data emas)
    const useReal = i.volume === 'REAL' && bars.some((b) => (b.rv ?? 0) > 0)
    const vol = bars.map((b) => (useReal ? (b.rv ?? 0) : b.v))
    // naik → 0, turun → 1, sama → warna bar sebelumnya (diukur dari data emas, bukan dokumentasi)
    const color: Series = []
    for (let t = 0; t < vol.length; t++) {
      color.push(t === 0 ? 0 : vol[t] > vol[t - 1] ? 0 : vol[t] < vol[t - 1] ? 1 : (color[t - 1] as number))
    }
    return { VOLUMES: vol, COLOR: color }
  },
}

export const MT5_AD: IndicatorSpec = {
  type: 'MT5_AD', label: 'Accumulation/Distribution', group: 'volume', pane: 'sub', precision: 0,
  inputs: [{ ...volumeIn }],
  buffers: [{ key: 'AD', label: 'A/D', color: '#20b2aa', width: 1, style: 'line' }],
  // kumulatif dari bar pertama yang dimuat; MT5 mulai dari awal seluruh riwayat, jadi levelnya bisa beda konstanta (bentuk sama)
  compute: (bars) => ({ AD: accDist(bars) }),
}

export const MT5_OBV: IndicatorSpec = {
  type: 'MT5_OBV', label: 'On Balance Volume', group: 'volume', pane: 'sub', precision: 0,
  inputs: [{ ...volumeIn }],
  buffers: [{ key: 'OBV', label: 'OBV', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars) {
    let acc = 0
    return { OBV: bars.map((b, t) => {
      if (t === 0) acc = b.v
      else if (b.c > bars[t - 1].c) acc += b.v
      else if (b.c < bars[t - 1].c) acc -= b.v
      return acc
    }) }
  },
}

export const MT5_MFI: IndicatorSpec = {
  type: 'MT5_MFI', label: 'Money Flow Index', group: 'volume', pane: 'sub', levels: [20, 80], precision: 2,
  inputs: [intIn('period', 'Periode', 14), { ...volumeIn }],
  buffers: [{ key: 'MFI', label: 'MFI', color: '#20b2aa', width: 1, style: 'line' }],
  compute(bars, i) {
    const p = num(i, 'period')
    const tp = appliedPrice(bars, 'TYPICAL')
    const out: Series = new Array(bars.length).fill(null)
    for (let t = p; t < bars.length; t++) {
      let pos = 0, neg = 0
      for (let k = 0; k < p; k++) {
        const j = t - k
        const flow = tp[j] * bars[j].v
        if (tp[j] > tp[j - 1]) pos += flow
        else if (tp[j] < tp[j - 1]) neg += flow
      }
      out[t] = neg !== 0 ? 100 - 100 / (1 + pos / neg) : 100
    }
    return { MFI: out }
  },
}
