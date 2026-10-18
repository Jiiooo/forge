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

describe('batch 3c: channels, pitchfork, fib & gann', async () => {
  const { disjoint, flattop, linreg, parallel, regression } = await import('./channels')
  const { forkOrigin } = await import('./pitchforks')
  const { fibChannel, fibCircles, fibFan, fibTimeZone, fibWedge, FIB_TIME, FIB_RINGS } = await import('./fib')
  const { gannBox, gannFan, GANN_FAN } = await import('./gann')
  const A = { x: 100, y: 200 }, B = { x: 300, y: 100 }, C = { x: 200, y: 250 }

  it('parallel channel: sisi kedua sejajar AB melalui C', () => {
    const [ab, side2] = lines(parallel([A, B, C], ctx))
    expect(ab).toEqual([A, B])
    const k = (B.y - A.y) / (B.x - A.x)
    expect((side2[1].y - side2[0].y) / (side2[1].x - side2[0].x)).toBeCloseTo(k)
    expect(side2[0].y + k * (C.x - side2[0].x)).toBeCloseTo(C.y)   // garis kedua melalui C
  })

  it('flat top datar di harga C; disjoint miring berlawanan', () => {
    expect(lines(flattop([A, B, C], ctx))[1].map((p) => p.y)).toEqual([250, 250])
    const d = lines(disjoint([A, B, C], ctx))[1]
    expect(d[1].y - d[0].y).toBe(-(B.y - A.y))
  })

  it('regresi: garis lurus sempurna → sd 0; regression trend memakai seri close', () => {
    expect(linreg([{ x: 0, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 5 }])).toEqual({ m: 2, b: 1, sd: 0 })
    const series = () => [{ x: 0, y: 10 }, { x: 10, y: 20 }, { x: 20, y: 30 }]
    const f = regression([A, B], { ...ctx, times: [0, 1], series })
    expect(lines(f)[0]).toEqual([{ x: 0, y: 10 }, { x: 20, y: 30 }])
    expect(lines(regression([A, B], ctx))).toHaveLength(1)   // tanpa data: garis bantu saja
  })

  it('titik asal varian pitchfork', () => {
    expect(forkOrigin('pitchfork', [A, B, C])).toEqual(A)
    expect(forkOrigin('schiff', [A, B, C])).toEqual({ x: 100, y: 150 })
    expect(forkOrigin('mschiff', [A, B, C])).toEqual({ x: 200, y: 150 })
    expect(forkOrigin('insidefork', [A, B, C])).toEqual({ x: 175, y: 187.5 })
  })

  it('fib channel, time zone, fan, circles, wedge: jumlah level', () => {
    expect(texts(fibChannel([A, B, C], ctx))).toContain('0.618')
    const tz = fibTimeZone([{ x: 0, y: 0 }, { x: 10, y: 0 }], ctx)
    expect(texts(tz)).toEqual(FIB_TIME.slice(0, -1).map(String))   // 89 × 10 px = 890 di luar 800 px: tidak digambar
    expect(lines(fibFan([A, B], ctx))).toHaveLength(8)
    expect(lines(fibCircles([A, B], ctx))).toHaveLength(FIB_RINGS.length + 1)
    expect(lines(fibWedge([A, B, C], ctx))).toHaveLength(2 + 6)
  })

  it('gann box: grid 7 level; gann fan 1x1 melalui B', () => {
    expect(texts(gannBox([A, B], ctx))).toEqual(['0', '0.25', '0.382', '0.5', '0.618', '0.75', '1'])
    const f = gannFan([A, B], ctx)
    expect(texts(f)).toHaveLength(GANN_FAN.length)
    const one = lines(f)[GANN_FAN.findIndex(([t, p]) => t === 1 && p === 1)]
    const k = (B.y - A.y) / (B.x - A.x)
    expect((one[1].y - one[0].y) / (one[1].x - one[0].x)).toBeCloseTo(k)
  })
})

describe('batch 3d: pola, Elliott, siklus, ikon', async () => {
  const { PATTERNS, cyclic, icon, pattern, priceRatio, sine, timeCycles } = await import('./patterns')
  const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 50 + i * 40, y: i % 2 ? 100 : 200 }))

  it('setiap pola: label titik sesuai spesifikasi', () => {
    for (const [id, spec] of Object.entries(PATTERNS)) {
      const n = spec.labels.length
      const f = pattern(spec, pts(n), Array.from({ length: n }, (_, i) => 4000 + (i % 2) * 100), ctx)
      for (const l of spec.labels.filter(Boolean)) expect(texts(f), id).toContain(l)
    }
  })

  it('XABCD: rasio harga AB/XA ditulis', () => {
    const v = [4000, 4100, 4038.2, 4080, 4010]
    expect(priceRatio(v, 0, 1, 2)).toBeCloseTo(0.618)
    expect(texts(pattern(PATTERNS.xabcd, pts(5), v, ctx))).toContain('0.618')
  })

  it('head and shoulders: neckline selebar chart', () => {
    const f = pattern(PATTERNS.headshoulders, pts(7), [0, 1, 0, 2, 0, 1, 0].map((x) => 4000 + x * 50), ctx)
    expect(lines(f).some((l) => l[0].x === 0 && l[1].x === 800)).toBe(true)
  })

  it('cyclic lines berjarak |B − A|; time cycles & sine selebar chart; ikon memakai emoji', () => {
    const c = lines(cyclic([{ x: 100, y: 0 }, { x: 300, y: 0 }], ctx)).map((l) => l[0].x)
    expect(c).toEqual([100, 300, 500, 700])
    expect(lines(timeCycles([{ x: 0, y: 200 }, { x: 200, y: 200 }], ctx))).toHaveLength(5)   // pusat 100..900, tepi kiri terakhir di 800
    const s = lines(sine([{ x: 100, y: 100 }, { x: 200, y: 300 }], ctx))[0]
    expect(s[0].x).toBeLessThan(0)
    expect(s.at(-1)!.x).toBeGreaterThan(800)
    expect(texts(icon([{ x: 1, y: 1 }], { ...ctx, text: '🚀' }))).toEqual(['🚀'])
  })
})
