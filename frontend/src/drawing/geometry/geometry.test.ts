import { describe, expect, it } from 'vitest'
import type { Ctx, Figure, Px } from './common'
import { DENSE_AT, extendRight, thinLabels } from './common'
import { FIB_LEVELS, fibPrice, fibRetracement } from './fib'
import { medianMid, pitchfork } from './pitchforks'
import { longShort, positionStats } from './projection'
import { brush, polyline, simplify } from './shapes'

// Sumbu harga palsu: 100 harga = 1 px, harga 4200 di y = 0
const ctx: Ctx = { width: 800, height: 400, priceToY: (p) => 4200 - p, digits: 2, color: '#2962ff' }
const lines = (f: Figure[]) => f.filter((x) => x.type === 'line').map((x) => (x.attrs as { coordinates: Px[] }).coordinates)
const texts = (f: Figure[]) => f.filter((x) => x.type === 'text').map((x) => (x.attrs as { text: string }).text)

describe('common', () => {
  it('extendRight sampai tepi kanan, garis tegak tidak diperpanjang', () => {
    expect(extendRight({ x: 0, y: 0 }, { x: 100, y: 50 }, 800)).toEqual({ x: 800, y: 400 })
    expect(extendRight({ x: 10, y: 0 }, { x: 10, y: 50 }, 800)).toEqual({ x: 10, y: 50 })
  })
})

describe('pitchfork', () => {
  const P = [{ x: 100, y: 200 }, { x: 200, y: 100 }, { x: 200, y: 300 }]
  it('median melalui titik tengah BC dan sampai tepi kanan; tine sejajar median', () => {
    const f = pitchfork(P, ctx)
    const [median, tineB, tineC] = lines(f)
    expect(medianMid(P)).toEqual({ x: 200, y: 200 })
    expect(median[0]).toEqual(P[0])
    expect(median[1].x).toBe(800)
    const slope = (s: Px[]) => (s[1].y - s[0].y) / (s[1].x - s[0].x)
    expect(slope(tineB)).toBeCloseTo(slope(median))
    expect(slope(tineC)).toBeCloseTo(slope(median))
  })
  it('saat menggambar: 2 titik → satu garis, 1 titik → kosong', () => {
    expect(lines(pitchfork(P.slice(0, 2), ctx))).toHaveLength(1)
    expect(pitchfork(P.slice(0, 1), ctx)).toEqual([])
  })
})

describe('fib retracement', () => {
  it('level 0 di titik kedua, 1 di titik pertama, 0.618 di harga benar dengan label', () => {
    expect(fibPrice(4100, 4200, 0)).toBe(4200)
    expect(fibPrice(4100, 4200, 1)).toBe(4100)
    expect(fibPrice(4100, 4200, 0.618)).toBeCloseTo(4138.2)
    const f = fibRetracement([{ x: 100, y: 100 }, { x: 300, y: 0 }], [4100, 4200], ctx)
    expect(texts(f)).toContain('0.618 (4138.20)')
    expect(texts(f)).toHaveLength(FIB_LEVELS.length)
    const lv618 = lines(f).find((c) => Math.abs(c[0].y - (4200 - 4138.2)) < 1e-6)
    expect(lv618).toEqual([{ x: 100, y: 4200 - 4138.2 }, { x: 300, y: 4200 - 4138.2 }])
  })
  it('kurang dari 2 titik → kosong', () => {
    expect(fibRetracement([{ x: 1, y: 1 }], [4100], ctx)).toEqual([])
  })
})

describe('long/short', () => {
  it('R:R dan validitas sisi', () => {
    expect(positionStats('buy', 4180, 4170, 4200)).toMatchObject({ rr: 2, valid: true })
    expect(positionStats('buy', 4180, 4190, 4200).valid).toBe(false)
    expect(positionStats('sell', 4180, 4190, 4160)).toMatchObject({ rr: 2, valid: true })
    expect(positionStats('sell', 4180, 4180, 4160).rr).toBeNull()
  })
  it('label menampilkan R:R, stop, target; sisi salah diberi peringatan', () => {
    const P = [{ x: 100, y: 20 }, { x: 100, y: 30 }, { x: 300, y: 0 }]
    const ok = texts(longShort('buy', P, [4180, 4170, 4200], ctx))
    expect(ok).toContain('LONG · R:R 2.00')
    expect(ok.some((t) => t.startsWith('Stop 4170.00'))).toBe(true)
    expect(ok.some((t) => t.startsWith('Target 4200.00'))).toBe(true)
    expect(texts(longShort('buy', P, [4180, 4190, 4200], ctx))).toContain('Posisi tidak valid (SL/TP di sisi salah)')
  })
})

describe('path/brush', () => {
  it('polyline memakai semua titik; brush lebih tebal', () => {
    const P = [{ x: 0, y: 0 }, { x: 10, y: 5 }, { x: 20, y: 0 }]
    expect(lines(polyline(P, ctx))[0]).toEqual(P)
    expect((brush(P, ctx)[0].styles as { size: number }).size).toBe(2)
    expect(polyline(P.slice(0, 1), ctx)).toEqual([])
  })
  it('simplify membuang titik yang hampir segaris (RDP), ujung dipertahankan', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i % 2 === 0 ? 0 : 0.1 }))
    const s = simplify(pts, 0.5)
    expect(s).toEqual([pts[0], pts[49]])
    const corner = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
    expect(simplify(corner, 0.5)).toEqual(corner)
  })
})

describe('offscreen (cadangan §1: lewati objek di luar layar)', () => {
  it('di kanan layar selalu dilewati; di kiri dilewati kecuali alat yang memanjang ke kanan', async () => {
    const { offscreen } = await import('../overlays')
    const left = [{ x: -50, y: 10 }, { x: -10, y: 20 }]
    const right = [{ x: 900, y: 10 }, { x: 950, y: 20 }]
    expect(offscreen('fibret', right, 800)).toBe(true)
    expect(offscreen('fibret', left, 800)).toBe(true)
    expect(offscreen('pitchfork', [...left, { x: -5, y: 30 }], 800)).toBe(false)  // median sampai tepi kanan
    expect(offscreen('fibret', [{ x: -50, y: 10 }, { x: 100, y: 20 }], 800)).toBe(false)  // sebagian di layar
    expect(offscreen('path', [], 800)).toBe(false)
  })
})

describe('alat MVP batch 3b', async () => {
  const { angleDeg, crossline, extended, hline, infoline, ray } = await import('./lines')
  const { fibExtPrice, fibExtension } = await import('./fib')
  const { dprange, priceDelta } = await import('./measure')
  const { note, pricelabel, text } = await import('./text')
  const { barsText } = await import('./common')

  it('ray dan extended sampai tepi; hline/crossline selebar chart', () => {
    expect(lines(ray([{ x: 100, y: 100 }, { x: 200, y: 50 }], ctx))[0][1]).toEqual({ x: 800, y: -250 })
    const [a, b] = lines(extended([{ x: 100, y: 100 }, { x: 200, y: 50 }], ctx))[0]
    expect([a.x, b.x]).toEqual([0, 800])
    expect(lines(hline([{ x: 300, y: 40 }], ctx))[0]).toEqual([{ x: 0, y: 40 }, { x: 800, y: 40 }])
    expect(lines(crossline([{ x: 300, y: 40 }], ctx))).toHaveLength(2)
  })

  it('info line: Δharga, %, bar, sudut', () => {
    expect(angleDeg({ x: 0, y: 100 }, { x: 100, y: 0 })).toBeCloseTo(45)
    const f = infoline([{ x: 0, y: 100 }, { x: 100, y: 0 }], [4100, 4141], { ...ctx, times: [0, 3_600_000], periodMs: 900_000 })
    expect(texts(f)[0]).toBe('+41.00 (1.00%) · 4 bar, 1j 0m · 45.0°')
  })

  it('fib extension memproyeksikan dari C sejauh (B − A) × level', () => {
    expect(fibExtPrice(4100, 4200, 4150, 1.618)).toBeCloseTo(4311.8)
    const f = fibExtension([{ x: 0, y: 100 }, { x: 50, y: 0 }, { x: 100, y: 50 }], [4100, 4200, 4150], ctx)
    expect(texts(f)).toContain('1.618 (4311.80)')
  })

  it('ukur: Δharga dan bar', () => {
    expect(priceDelta([4100, 4059], 2)).toBe('-41.00 (-1.00%)')
    expect(barsText(0, 2 * 86_400_000 + 3_600_000, 3_600_000)).toBe('49 bar, 2h 1j')
    const f = dprange([{ x: 0, y: 0 }, { x: 100, y: 50 }], [4100, 4141], { ...ctx, times: [0, 900_000], periodMs: 900_000 })
    expect(texts(f)[0]).toBe('+41.00 (+1.00%) · 1 bar, 0j 15m')
  })

  it('teks, catatan, label harga', () => {
    expect(texts(text([{ x: 1, y: 1 }], { ...ctx, text: 'Support' }))).toEqual(['Support'])
    expect(texts(note([{ x: 1, y: 1 }], ctx))).toEqual(['Catatan'])
    expect(texts(pricelabel([{ x: 1, y: 1 }], [4123.456], ctx))).toEqual(['4123.46'])
  })
})

describe('label disederhanakan saat padat (mitigasi spike)', () => {
  const figs: Figure[] = [
    { type: 'line', attrs: { coordinates: [] } },
    { type: 'text', attrs: { x: 0, y: 0, text: '0.618' } },
  ]
  it('di bawah batas: semua figur tetap', () => {
    expect(thinLabels('fibret', figs, DENSE_AT)).toHaveLength(2)
  })
  it('di atas batas: label garis/fib dibuang, alat teks dan ukur tetap berlabel', () => {
    expect(thinLabels('fibret', figs, DENSE_AT + 1).map((f) => f.type)).toEqual(['line'])
    expect(thinLabels('note', figs, DENSE_AT + 1)).toHaveLength(2)
    expect(thinLabels('pricerange', figs, DENSE_AT + 1)).toHaveLength(2)
  })
})
