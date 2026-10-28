// Kinerja (T7B-1 langkah 7): 20 instance campuran × 5000 bar. Target ≤ 50 ms di PC [estimated]; angka dicatat di Laporan.
import { describe, expect, it } from 'vitest'
import { loadGolden } from './golden'
import { makeInstance, specOf } from './specs'
import type { Bar } from './types'

describe('kinerja hitung indikator', () => {
  it('20 instance campuran pada 5000 bar', () => {
    const base = loadGolden()[0].bars
    const bars: Bar[] = Array.from({ length: 5000 }, (_, i) => base[i % base.length])
    const types = ['MT5_MA', 'MT5_MA', 'MT5_MA', 'MT5_MA', 'MT5_BANDS', 'MT5_BANDS', 'MT5_RSI', 'MT5_RSI', 'MT5_MACD', 'MT5_MACD',
      'MT5_STOCH', 'MT5_STOCH', 'MT5_ATR', 'MT5_ATR', 'MT5_VOLUMES', 'MT5_ICHIMOKU', 'MT5_ICHIMOKU', 'MT5_ALLIGATOR', 'MT5_ALLIGATOR', 'MT5_MA']
    const insts = types.map((t) => makeInstance(t)!)
    const run = () => { for (const i of insts) specOf(i.type)!.compute(bars, i.inputs) }
    run()                                   // pemanasan JIT
    const times: number[] = []
    for (let k = 0; k < 5; k++) { const t0 = performance.now(); run(); times.push(performance.now() - t0) }
    times.sort((a, b) => a - b)
    console.log(`PERF 20 instance × 5000 bar: median ${times[2].toFixed(1)} ms, min ${times[0].toFixed(1)} ms, maks ${times[4].toFixed(1)} ms`)
    expect(insts).toHaveLength(20)
    expect(times[2]).toBeLessThan(250)      // batas longgar agar tes tidak rapuh di mesin lambat; target 50 ms dicatat di Laporan
  })
})
