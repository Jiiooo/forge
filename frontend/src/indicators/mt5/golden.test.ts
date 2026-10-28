// Tes emas (D7/7B.5): buffer hasil hitung = CSV dari terminal MT5 demo (G2) pada 1000 bar terakhir tiap file.
import { describe, expect, it } from 'vitest'
import { loadGatorGolden, loadGolden, type GoldenColumn } from './golden'
import { specOf } from './specs'
import type { Inputs } from './types'

const TOL = 1e-9          // |Δ| ≤ TOL × max(1, |nilai MT5|); toleransi global tidak dilonggarkan
/** Pengecualian per indikator (T7B-2), selalu dengan alasan terukur; semua selain ini memakai TOL. */
const TOL_BY: Record<string, number> = {
  // MT5 menjumlah SMA berjalan sepanjang seluruh riwayat (bukan jendela 2000 bar); selisih pembulatan ±4e-9 diperkuat
  // pembagi kecil (0,015 × deviasi rata-rata) saat nilai CCI mendekati 0. Terukur: terburuk 3,9e-9.
  CCI: 1e-8,
  // Chaikin = selisih MA(AD); AD MT5 berawal di seluruh riwayat (level beda ±3,6e6), LWMA inkremental di nilai sebesar itu
  // menyisakan galat ±1,6e-4 (naik pelan). EMA/SMA/SMMA tidak terpengaruh. Terukur: terburuk 5,2e-5 relatif.
  CHAIKIN: 5e-4,
  // StdDev dengan MA LWMA: MT5 memakai LWMA inkremental pada harga ±4000 (XAU); selisih urutan penjumlahan ±1e-8. Terukur: terburuk 9,8e-9.
  STDDEV: 2e-8,
}
/** Kumulatif: MT5 mulai dari awal seluruh riwayat, aplikasi dari bar pertama yang dimuat, jadi levelnya beda konstanta.
 *  Dites sebagai bentuk: selisih terhadap MT5 harus konstan (diratakan di bar pertama yang dicek). */
const OFFSET_INVARIANT = new Set(['AD', 'OBV'])
const CHECK_LAST = 1000

const num = (s: string) => Number(s)
const FAMILY: Record<string, (p: GoldenColumn['params']) => { type: string; inputs: Inputs }> = {
  MA_SMA: (p) => maOf(p, 'SMA'), MA_EMA: (p) => maOf(p, 'EMA'), MA_SMMA: (p) => maOf(p, 'SMMA'), MA_LWMA: (p) => maOf(p, 'LWMA'),
  BANDS: (p) => ({ type: 'MT5_BANDS', inputs: { period: num(p.period), shift: num(p.shift), deviation: num(p.deviation), price: p.applied } }),
  RSI: (p) => ({ type: 'MT5_RSI', inputs: { period: num(p.period), price: p.applied } }),
  MACD: (p) => ({ type: 'MT5_MACD', inputs: { fast: num(p.fast), slow: num(p.slow), signal: num(p.signal), price: p.applied } }),
  STOCH: (p) => ({ type: 'MT5_STOCH', inputs: { k: num(p.k), d: num(p.d), slowing: num(p.slowing), method: p.ma_method, field: p.price_field } }),
  ATR: (p) => ({ type: 'MT5_ATR', inputs: { period: num(p.period) } }),
  BEARS: (p) => ({ type: 'MT5_BEARS', inputs: { period: num(p.period) } }),
  BULLS: (p) => ({ type: 'MT5_BULLS', inputs: { period: num(p.period) } }),
  CHAIKIN: (p) => ({ type: 'MT5_CHAIKIN', inputs: { fast: num(p.fast), slow: num(p.slow), method: p.ma_method, volume: p.volume } }),
  CCI: (p) => ({ type: 'MT5_CCI', inputs: { period: num(p.period), price: p.applied } }),
  DEMARKER: (p) => ({ type: 'MT5_DEMARKER', inputs: { period: num(p.period) } }),
  FORCE: (p) => ({ type: 'MT5_FORCE', inputs: { period: num(p.period), method: p.ma_method, volume: p.volume } }),
  MOMENTUM: (p) => ({ type: 'MT5_MOMENTUM', inputs: { period: num(p.period), price: p.applied } }),
  OSMA: (p) => ({ type: 'MT5_OSMA', inputs: { fast: num(p.fast), slow: num(p.slow), signal: num(p.signal), price: p.applied } }),
  RVI: (p) => ({ type: 'MT5_RVI', inputs: { period: num(p.period) } }),
  TRIX: (p) => ({ type: 'MT5_TRIX', inputs: { period: num(p.period), price: p.applied } }),
  WPR: (p) => ({ type: 'MT5_WPR', inputs: { period: num(p.period) } }),
  AD: (p) => ({ type: 'MT5_AD', inputs: { volume: p.volume } }),
  MFI: (p) => ({ type: 'MT5_MFI', inputs: { period: num(p.period), volume: p.volume } }),
  OBV: (p) => ({ type: 'MT5_OBV', inputs: { volume: p.volume } }),
  AO: () => ({ type: 'MT5_AO', inputs: {} }),
  AC: () => ({ type: 'MT5_AC', inputs: {} }),
  FRACTALS: () => ({ type: 'MT5_FRACTALS', inputs: {} }),
  BWMFI: (p) => ({ type: 'MT5_BWMFI', inputs: { volume: p.volume } }),
  GATOR: (p) => ({
    type: 'MT5_GATOR',
    inputs: {
      jawPeriod: num(p.jaw_period), jawShift: num(p.jaw_shift), teethPeriod: num(p.teeth_period), teethShift: num(p.teeth_shift),
      lipsPeriod: num(p.lips_period), lipsShift: num(p.lips_shift), method: p.ma_method, price: p.applied,
    },
  }),
  AMA: (p) => ({ type: 'MT5_AMA', inputs: { period: num(p.ama_period), fast: num(p.fast), slow: num(p.slow), shift: num(p.shift), price: p.applied } }),
  ADX: (p) => ({ type: 'MT5_ADX', inputs: { period: num(p.period) } }),
  ADXW: (p) => ({ type: 'MT5_ADXW', inputs: { period: num(p.period) } }),
  DEMA: (p) => ({ type: 'MT5_DEMA', inputs: { period: num(p.period), shift: num(p.shift), price: p.applied } }),
  TEMA: (p) => ({ type: 'MT5_TEMA', inputs: { period: num(p.period), shift: num(p.shift), price: p.applied } }),
  ENVELOPES: (p) => ({ type: 'MT5_ENVELOPES', inputs: { period: num(p.ma_period), shift: num(p.ma_shift), method: p.ma_method, price: p.applied, deviation: num(p.deviation) } }),
  FRAMA: (p) => ({ type: 'MT5_FRAMA', inputs: { period: num(p.ma_period), shift: num(p.ma_shift), price: p.applied } }),
  VIDYA: (p) => ({ type: 'MT5_VIDYA', inputs: { cmo: num(p.cmo_period), ema: num(p.ema_period), shift: num(p.ma_shift), price: p.applied } }),
  STDDEV: (p) => ({ type: 'MT5_STDDEV', inputs: { period: num(p.ma_period), shift: num(p.ma_shift), method: p.ma_method, price: p.applied } }),
  SAR: (p) => ({ type: 'MT5_SAR', inputs: { step: num(p.step), maximum: num(p.maximum) } }),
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

describe('indikator MT5 cocok dengan CSV emas', () => {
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
        const tol = TOL_BY[c.indicator] ?? TOL
        const off = OFFSET_INVARIANT.has(c.indicator) ? (gold[n - CHECK_LAST] as number) - (mine[n - CHECK_LAST] as number) : 0
        for (let t = n - CHECK_LAST; t < n; t++) {
          const g = gold[t], m = mine[t] === null || mine[t] === undefined ? mine[t] : (mine[t] as number) + off
          if (g === null) { if (m !== null) bad.push(`${c.name} t=${t}: MT5 kosong, hitung ${m}`); continue }
          if (m === null || m === undefined) { missing++; continue }
          if (Math.abs(m - g) > tol * Math.max(1, OFFSET_INVARIANT.has(c.indicator) ? Math.abs(m) : Math.abs(g))) bad.push(`${c.name} t=${t}: MT5 ${g}, hitung ${m}, Δ ${m - g}`)
        }
        // Chikou: baris n-kijun memakai close bar 0 (belum tertutup, tidak diekspor), jadi satu baris boleh kosong
        if (missing > (c.indicator === 'ICHIMOKU' && c.buffer === 'CHIKOU' ? 1 : 0)) bad.push(`${c.name}: ${missing} bar MT5 ada nilai, hitung kosong`)
      }
      expect(bad.slice(0, 10)).toEqual([])
    })
  }
})

// T7B-2a: 7 set parameter Gator + Alligator (EURUSD H1, ekspor khusus GatorOnly). Aturan shift efektif Gator
// (gatorShifts di billwilliams.ts) harus cocok dengan semua buffer, termasuk warna.
describe('Gator MT5 cocok dengan ekspor emas khusus (7 set)', () => {
  const g = loadGatorGolden()
  const sets = [...new Set(g.columns.map((c) => c.name.split('_')[0]))]
  it('memuat 7 set × 2000 bar', () => {
    expect(sets).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G'])
    expect(g.bars).toHaveLength(2000)
  })
  for (const set of sets) {
    it(`set ${set}`, () => {
      const cols = g.columns.filter((c) => c.name.startsWith(`${set}_`))
      expect(cols.length).toBe(7)
      const bad: string[] = []
      for (const c of cols) {
        const { type, inputs } = FAMILY[c.indicator](c.params)
        const mine = specOf(type)!.compute(g.bars, inputs)[c.buffer]
        expect(mine, `${c.name}`).toBeDefined()
        const gold = g.values[c.name]
        const n = gold.length
        for (let t = n - CHECK_LAST; t < n; t++) {
          const gv = gold[t], m = mine[t] ?? null
          if (gv === null) { if (m !== null) bad.push(`${c.name} t=${t}: MT5 kosong, hitung ${m}`); continue }
          // set E: Lips digeser −1 (baris t = Lips[t+1]); baris terakhir butuh bar 0 (belum tertutup, tidak diekspor), seperti Chikou
          if (m === null && t === n - 1 && set === 'E' && c.buffer.startsWith('LOWER')) continue
          if (m === null) { bad.push(`${c.name} t=${t}: MT5 ${gv}, hitung kosong`); continue }
          if (Math.abs(m - gv) > TOL * Math.max(1, Math.abs(gv))) bad.push(`${c.name} t=${t}: MT5 ${gv}, hitung ${m}`)
        }
      }
      expect(bad.slice(0, 10)).toEqual([])
    })
  }
})
