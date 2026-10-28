// Pemeriksaan skema ke-38 spec: bawaan sah, hitung tidak melempar, panjang keluaran = bar + horizon, level bawaan MT5.
import { describe, expect, it } from 'vitest'
import { defaultInputs, normalizeInputs, SPECS, specOf } from './specs'
import type { Bar } from './types'

const bars: Bar[] = Array.from({ length: 120 }, (_, i) => {
  const c = 100 + Math.sin(i / 5) * 5 + i * 0.05
  return { o: c - 0.3, h: c + 1, l: c - 1, c, v: 100 + (i % 7) * 10 }
})

describe('38 spesifikasi indikator MT5', () => {
  it('jumlah dan tipe unik', () => {
    expect(SPECS).toHaveLength(38)
    expect(new Set(SPECS.map((s) => s.type)).size).toBe(38)
  })

  for (const spec of SPECS) {
    it(`${spec.type}: input bawaan sah, hitung menghasilkan semua buffer sepanjang bar + horizon`, () => {
      const inputs = defaultInputs(spec)
      expect(normalizeInputs(spec, inputs)).toEqual(inputs)
      const out = spec.compute(bars, inputs)
      const h = spec.horizon ? spec.horizon(inputs) : 0
      for (const b of spec.buffers) {
        expect(out[b.key], `${spec.type}.${b.key}`).toBeDefined()
        expect(out[b.key]).toHaveLength(bars.length + h)
        if (b.colorFrom) expect(out[b.colorFrom]).toBeDefined()
      }
    })
  }

  it('level bawaan mengikuti MT5', () => {
    expect(specOf('MT5_CCI')!.levels).toEqual([-100, 100])
    expect(specOf('MT5_DEMARKER')!.levels).toEqual([0.3, 0.7])
    expect(specOf('MT5_MFI')!.levels).toEqual([20, 80])
    expect(specOf('MT5_WPR')!.levels).toEqual([-20, -80])
    expect(specOf('MT5_RVI')!.levels).toBeUndefined()
  })

  it('Fractals digambar sebagai panah atas/bawah', () => {
    const f = specOf('MT5_FRACTALS')!
    expect(f.buffers.map((b) => [b.style, b.arrow])).toEqual([['arrow', 'up'], ['arrow', 'down']])
  })

  it('Gator: histogram atas ≥ 0 dan bawah ≤ 0', () => {
    const g = specOf('MT5_GATOR')!
    const out = g.compute(bars, defaultInputs(g))
    expect(out.UPPER.every((v) => v === null || v >= 0)).toBe(true)
    expect(out.LOWER.every((v) => v === null || v <= 0)).toBe(true)
  })
})
