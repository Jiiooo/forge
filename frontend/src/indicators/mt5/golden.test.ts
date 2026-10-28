// Tes emas (D7/7B.5): buffer hasil hitung = CSV dari terminal MT5 demo (G2) pada 1000 bar terakhir tiap file.
import { describe, expect, it } from 'vitest'
import { loadGolden, type GoldenColumn } from './golden'
import { specOf } from './specs'
import type { Inputs } from './types'

const TOL = 1e-9          // |Δ| ≤ TOL × max(1, |nilai MT5|); tidak ada pengecualian per indikator (lihat Laporan T7B-1)
const CHECK_LAST = 1000

const num = (s: string) => Number(s)
const FAMILY: Record<string, (p: GoldenColumn['params']) => { type: string; inputs: Inputs }> = {
  MA_SMA: (p) => maOf(p, 'SMA'), MA_EMA: (p) => maOf(p, 'EMA'), MA_SMMA: (p) => maOf(p, 'SMMA'), MA_LWMA: (p) => maOf(p, 'LWMA'),
  BANDS: (p) => ({ type: 'MT5_BANDS', inputs: { period: num(p.period), shift: num(p.shift), deviation: num(p.deviation), price: p.applied } }),
  RSI: (p) => ({ type: 'MT5_RSI', inputs: { period: num(p.period), price: p.applied } }),
  MACD: (p) => ({ type: 'MT5_MACD', inputs: { fast: num(p.fast), slow: num(p.slow), signal: num(p.signal), price: p.applied } }),
  STOCH: (p) => ({ type: 'MT5_STOCH', inputs: { k: num(p.k), d: num(p.d), slowing: num(p.slowing), method: p.ma_method, field: p.price_field } }),
  ATR: (p) => ({ type: 'MT5_ATR', inputs: { period: num(p.period) } }),
  VOLUMES: (p) => ({ type: 'MT5_VOLUMES', inputs: { volume: p.volume } }),
  ICHIMOKU: (p) => ({ type: 'MT5_ICHIMOKU', inputs: { tenkan: num(p.tenkan), kijun: num(p.kijun), senkouB: num(p.senkou_b) } }),
  ALLIGATOR: (p) => ({
    type: 'MT5_ALLIGATOR',
    inputs: {
      jawPeriod: num(p.jaw_period), jawShift: num(p.jaw_shift), teethPeriod: num(p.teeth_period), teethShift: num(p.teeth_shift),
      lipsPeriod: num(p.lips_period), lipsShift: num(p.lips_shift), method: p.ma_method, price: p.applied,
    },
  }),
}
function maOf(p: GoldenColumn['params'], method: string) {
  return { type: 'MT5_MA', inputs: { period: num(p.ma_period), shift: num(p.ma_shift), method, price: p.applied } }
}

const files = loadGolden()

describe('indikator MT5 batch 1 cocok dengan CSV emas', () => {
  it('memuat 6 file × 2000 bar', () => {
    expect(files).toHaveLength(6)
    for (const f of files) expect(f.bars).toHaveLength(2000)
  })

  for (const f of files) {
    const cols = f.columns.filter((c) => FAMILY[c.indicator])
    it(`${f.file}: ${cols.length} kolom`, () => {
      expect(cols.length).toBeGreaterThanOrEqual(15)
      const cache = new Map<string, Record<string, (number | null)[]>>()
      const bad: string[] = []
      for (const c of cols) {
        const { type, inputs } = FAMILY[c.indicator](c.params)
        const spec = specOf(type)!
        const key = `${type}:${JSON.stringify(inputs)}`
        if (!cache.has(key)) cache.set(key, spec.compute(f.bars, inputs))
        const mine = cache.get(key)![c.buffer]
        expect(mine, `${c.name} buffer ${c.buffer}`).toBeDefined()
        const gold = f.values[c.name]
        const n = gold.length
        let missing = 0
        for (let t = n - CHECK_LAST; t < n; t++) {
          const g = gold[t], m = mine[t]
          if (g === null) { if (m !== null) bad.push(`${c.name} t=${t}: MT5 kosong, hitung ${m}`); continue }
          if (m === null || m === undefined) { missing++; continue }
          if (Math.abs(m - g) > TOL * Math.max(1, Math.abs(g))) bad.push(`${c.name} t=${t}: MT5 ${g}, hitung ${m}, Δ ${m - g}`)
        }
        // Chikou: baris n-kijun memakai close bar 0 (belum tertutup, tidak diekspor), jadi satu baris boleh kosong
        if (missing > (c.indicator === 'ICHIMOKU' && c.buffer === 'CHIKOU' ? 1 : 0)) bad.push(`${c.name}: ${missing} bar MT5 ada nilai, hitung kosong`)
      }
      expect(bad.slice(0, 10)).toEqual([])
    })
  }
})
