import { describe, expect, it } from 'vitest'
import type { Ctx, Figure, Px } from './common'
import { avwap, barsPattern, forecast, ghostFeed, volProfile, volumeProfile, vwapSeries, type BarPx } from './forecast'

// 1 harga = 1 px, harga 4200 di y = 0
const ctx: Ctx = { width: 800, height: 400, priceToY: (p) => 4200 - p, digits: 2, color: '#2962ff', barSpace: 10 }
const texts = (f: Figure[]) => f.filter((x) => x.type === 'text').map((x) => (x.attrs as { text: string }).text)
const coords = (f: Figure) => (f.attrs as { coordinates: Px[] }).coordinates
const bar = (i: number, o: number, c: number, v = 100): BarPx => ({ t: i * 1000, x: 100 + i * 10, o, h: Math.max(o, c) + 2, l: Math.min(o, c) - 2, c, v })

describe('batch 3e: proyeksi & volume', () => {
  it('forecast: Δharga, % dan durasi bar; hijau bila naik', () => {
    const f = forecast([{ x: 0, y: 200 }, { x: 100, y: 100 }], [4000, 4100], { ...ctx, times: [0, 3_600_000], periodMs: 900_000 })
    expect(texts(f)).toEqual(['+100.00 (2.50%) · 4 bar, 1j 0m'])
  })

  it('bars pattern: salinan bergeser sepanjang rentang dan setinggi close akhir − open awal', () => {
    const src = [bar(0, 4000, 4010), bar(1, 4010, 4020), bar(2, 4020, 4030)]
    const f = barsPattern([{ x: 100, y: 0 }, { x: 120, y: 0 }], { ...ctx, times: [0, 2000], bars: () => src })
    const wick = coords(f[1])          // f[0] = bingkai rentang
    expect(wick[0].x).toBe(100 + 3 * 10)                 // geser 3 bar × 10 px
    expect(wick[0].y).toBe(4200 - (4012 + 30))           // high bar pertama + dp 30
  })

  it('ghost feed: satu candle per lebar bar sepanjang jalur', () => {
    const f = ghostFeed([{ x: 0, y: 100 }, { x: 100, y: 50 }], ctx)
    expect(f.filter((x) => x.type === 'polygon')).toHaveLength(10)
  })

  it('VWAP kumulatif tertimbang volume', () => {
    const v = vwapSeries([{ ...bar(0, 0, 0), h: 12, l: 6, c: 9, v: 1 }, { ...bar(1, 0, 0), h: 30, l: 24, c: 27, v: 2 }])
    expect(v[0]).toBe(9)
    expect(v[1]).toBe((9 + 27 * 2) / 3)
    const f = avwap([{ x: 100, y: 0 }], { ...ctx, times: [0], bars: () => [bar(0, 4000, 4010), bar(1, 4010, 4020)] })
    expect(f[0].type).toBe('line')
    expect(texts(f)).toEqual(['VWAP'])
  })

  it('volume profile: POC di level volume terbesar, naik/turun dipisah', () => {
    const p = volumeProfile([bar(0, 4000, 4010, 10), bar(1, 4050, 4040, 500), bar(2, 4090, 4100, 10)], 10)!
    expect(p.lo).toBe(3998)
    const mid = Math.floor((4045 - 3998) / p.step)
    expect(p.poc).toBe(mid)
    expect(p.down[mid]).toBe(500)
    expect(texts(volProfile([{ x: 100, y: 0 }, { x: 120, y: 0 }], { ...ctx, times: [0, 2000], bars: () => [bar(0, 4000, 4010), bar(1, 4010, 4020)] })))
      .toEqual(['POC'])
  })
})
