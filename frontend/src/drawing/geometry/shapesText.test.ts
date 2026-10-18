import { describe, expect, it } from 'vitest'
import type { Ctx, Figure, Px } from './common'
import { arc, arrow, arrowHead, arrowMark, circle, dcurve, ellipse, highlighter, polygon, quad, rect, rotrect, triangle } from './shapes'
import { callout, flag, parseTable, pricenote, signpost, table } from './text'

const ctx: Ctx = { width: 800, height: 400, priceToY: (p) => 4200 - p, digits: 2, color: '#2962ff' }
const coords = (f: Figure) => (f.attrs as { coordinates: Px[] }).coordinates
const texts = (f: Figure[]) => f.filter((x) => x.type === 'text').map((x) => (x.attrs as { text: string }).text)
const A = { x: 100, y: 100 }, B = { x: 200, y: 160 }

describe('bentuk & kuas (batch 3d)', () => {
  it('rectangle: 4 sudut, isian + garis tertutup', () => {
    const [fill, edge] = rect([A, B], ctx)
    expect(coords(fill)).toEqual([A, { x: 200, y: 100 }, B, { x: 100, y: 160 }])
    expect(coords(edge)).toHaveLength(5)
  })

  it('rotated rectangle: lebar = jarak tegak lurus C ke AB', () => {
    const pts = coords(rotrect([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 30 }], ctx)[0])
    expect(pts[2]).toEqual({ x: 100, y: 30 })
    expect(pts[3]).toEqual({ x: 0, y: 30 })
  })

  it('circle berjari-jari |AB|; ellipse di dalam kotak AB', () => {
    const c = coords(circle([{ x: 0, y: 0 }, { x: 30, y: 40 }], ctx)[0])
    expect(c.every((p) => Math.abs(Math.hypot(p.x, p.y) - 50) < 1e-6)).toBe(true)
    const e = coords(ellipse([A, B], ctx)[0])
    expect(Math.min(...e.map((p) => p.x))).toBeCloseTo(100)
    expect(Math.max(...e.map((p) => p.y))).toBeCloseTo(160)
  })

  it('kurva kuadratik lewat A dan B; arc tertutup; double curve simetris di tengah', () => {
    const q = quad(A, B, { x: 150, y: 0 })
    expect(q[0]).toEqual(A)
    expect(q.at(-1)).toEqual(B)
    expect(arc([A, B, { x: 150, y: 0 }], ctx)[0].type).toBe('polygon')
    const d = coords(dcurve([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 30, y: -50 }], ctx)[0])
    expect(d[20].x).toBeCloseTo(50)
    expect(d[20].y).toBeCloseTo(0)
  })

  it('triangle/polyline: 2 titik = garis, 3+ = tertutup', () => {
    expect(triangle([A, B], ctx)[0].type).toBe('line')
    expect(polygon([A, B, { x: 0, y: 0 }], ctx)[0].type).toBe('polygon')
  })

  it('panah: kepala di ujung B; arrow mark up di bawah titik, down di atas', () => {
    expect(arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 10)[1]).toEqual({ x: 100, y: 0 })
    expect(arrow([A, B], ctx)).toHaveLength(2)
    expect(Math.max(...coords(arrowMark([A], ctx, 'up')[0]).map((p) => p.y))).toBeGreaterThan(A.y)
    expect(Math.min(...coords(arrowMark([A], ctx, 'down')[0]).map((p) => p.y))).toBeLessThan(A.y)
  })

  it('highlighter: lebar dan transparan, kuning bila warna bawaan', () => {
    const f = highlighter([A, B], ctx)[0]
    expect((f.styles as { color: string; size: number }).color).toBe('rgba(255,235,59,0.35)')
    expect((f.styles as { size: number }).size).toBe(10)
  })
})

describe('teks & anotasi (batch 3d)', () => {
  it('price note menulis harga titik pertama dan teks', () => {
    expect(texts(pricenote([A, B], [4123.456, 0], { ...ctx, text: 'cek' }))).toEqual(['4123.46 · cek'])
  })
  it('callout, signpost memakai teks; flag tanpa teks', () => {
    expect(texts(callout([A, B], { ...ctx, text: 'Hai' }))).toEqual(['Hai'])
    expect(texts(signpost([A], { ...ctx, text: 'Rilis CPI' }))).toEqual(['Rilis CPI'])
    expect(texts(flag([A], ctx))).toEqual([])
  })
  it('table: "a|b;c|d" → sel per baris/kolom', () => {
    expect(parseTable('Level|Harga; S1 | 4100')).toEqual([['Level', 'Harga'], ['S1', '4100']])
    expect(texts(table([A], { ...ctx, text: 'Level|Harga;S1|4100' }))).toEqual(['Level', 'Harga', 'S1', '4100'])
  })
})
