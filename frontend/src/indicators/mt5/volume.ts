import type { IndicatorSpec, Series } from './types'
import { VOLUME_TYPES } from './types'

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
