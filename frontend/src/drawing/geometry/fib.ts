// Fibonacci retracement (2 titik) dan trend-based extension (3 titik).
// Retracement seperti TradingView: level 0 di titik kedua (B), level 1 di titik pertama (A).
// Extension: level diproyeksikan dari titik C sejauh (B − A) × level.
import { alpha, arcPoints, dist, extendRight, fillPolygon, label, levelColor, line, type Ctx, type Figure, type Px } from './common'

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.618, 2.618, 3.618, 4.236]
export const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86']

export function fibPrice(a: number, b: number, level: number): number {
  return b + (a - b) * level
}

export function fibExtPrice(a: number, b: number, c: number, level: number): number {
  return c + (b - a) * level
}

/** Pita + garis + label per level, di antara x0 dan x1. */
function levelBands(prices: { lv: number; price: number }[], x0: number, x1: number, ctx: Ctx): Figure[] {
  const rows = prices.map((r, i) => ({ ...r, y: ctx.priceToY(r.price), color: FIB_COLORS[i % FIB_COLORS.length] }))
  const figs: Figure[] = []
  for (let i = 0; i + 1 < rows.length; i++) {
    const r = rows[i], s = rows[i + 1]
    figs.push(fillPolygon([{ x: x0, y: r.y }, { x: x1, y: r.y }, { x: x1, y: s.y }, { x: x0, y: s.y }], alpha(r.color, 0.08)))
  }
  for (const r of rows) {
    figs.push(line([{ x: x0, y: r.y }, { x: x1, y: r.y }], r.color))
    figs.push(label(x0 - 4, r.y, `${r.lv} (${r.price.toFixed(ctx.digits)})`, r.color, { align: 'right', baseline: 'middle' }))
  }
  return figs
}

export function fibRetracement(P: Px[], values: number[], ctx: Ctx, levels = FIB_LEVELS): Figure[] {
  if (P.length < 2 || values.length < 2) return []
  const [a, b] = P
  return [line([a, b], '#787b86', { dashed: true }),
          ...levelBands(levels.map((lv) => ({ lv, price: fibPrice(values[0], values[1], lv) })),
                        Math.min(a.x, b.x), Math.max(a.x, b.x), ctx)]
}

export function fibExtension(P: Px[], values: number[], ctx: Ctx, levels = FIB_EXT_LEVELS): Figure[] {
  if (P.length < 2) return []
  const guide = line(P.slice(0, 3), '#787b86', { dashed: true })
  if (P.length < 3 || values.length < 3) return [guide]
  const c = P[2]
  const x1 = c.x + Math.max(60, Math.abs(P[1].x - P[0].x))
  return [guide, ...levelBands(levels.map((lv) => ({ lv, price: fibExtPrice(values[0], values[1], values[2], lv) })), c.x, x1, ctx)]
}

// ---------- batch 3c: alat Fibonacci lainnya ----------
export const FIB_CHANNEL_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]
export const FIB_TIME = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]
export const FIB_FAN = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]
export const FIB_RINGS = [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]

/** Fib channel: AB sebagai garis dasar, level sejajar menuju offset titik C. */
export function fibChannel(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  if (P.length === 2) return [line([P[0], P[1]], ctx.color)]
  const [a, b, q] = P
  const k = (b.y - a.y) / ((b.x - a.x) || 1)
  const dy = q.y - (a.y + k * (q.x - a.x))
  return FIB_CHANNEL_LEVELS.flatMap((lv, i) => {
    const p0 = { x: a.x, y: a.y + dy * lv }, p1 = { x: b.x, y: b.y + dy * lv }
    return [line([p0, p1], levelColor(i)), label(p0.x - 4, p0.y, String(lv), levelColor(i), { align: 'right', baseline: 'middle' })]
  })
}

/** Fib time zone: garis vertikal pada A + (B − A) × deret Fibonacci. */
export function fibTimeZone(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const dx = P[1].x - P[0].x
  const figs: Figure[] = []
  FIB_TIME.forEach((n, i) => {
    const x = P[0].x + dx * n
    if (x < -10 || x > ctx.width + 10) return
    figs.push(line([{ x, y: 0 }, { x, y: ctx.height }], levelColor(i)))
    figs.push(label(x + 3, ctx.height - 4, String(n), levelColor(i)))
  })
  return figs
}

/** Fib speed resistance fan: sinar dari A ke B.x pada tinggi A + (B − A) × level. */
export function fibFan(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const figs: Figure[] = FIB_FAN.map((lv, i) => line([a, extendRight(a, { x: b.x, y: a.y + (b.y - a.y) * lv }, ctx.width)], levelColor(i)))
  figs.push(line([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a], ctx.color, { dashed: true }))
  return figs
}

/** Fib circles: lingkaran berpusat A dengan jari-jari |AB| × level. */
export function fibCircles(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const r = dist(P[0], P[1])
  return [...FIB_RINGS.map((lv, i) => line(arcPoints(P[0].x, P[0].y, r * lv, r * lv, 0, Math.PI * 2, 72), levelColor(i + 1))),
          line([P[0], P[1]], ctx.color, { dashed: true })]
}

/** Fib speed resistance arcs: setengah lingkaran berpusat B ke arah A. */
export function fibArcs(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const r = dist(a, b), up = a.y > b.y            // A di bawah B → busur ke bawah
  const [s0, s1] = up ? [0, Math.PI] : [Math.PI, Math.PI * 2]
  return [...FIB_RINGS.slice(0, 6).map((lv, i) => line(arcPoints(b.x, b.y, r * lv, r * lv, s0, s1), levelColor(i + 1))),
          line([a, b], ctx.color, { dashed: true })]
}

/** Fib spiral: spiral emas berpusat A melalui B (faktor 1,618 per seperempat putaran). */
export function fibSpiral(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const R = dist(a, b), a0 = Math.atan2(b.y - a.y, b.x - a.x), k = Math.log(1.618) / (Math.PI / 2)
  const pts: Px[] = []
  for (let th = -5 * Math.PI; th <= 1.2 * Math.PI; th += 0.05) {
    const r = R * Math.exp(k * th)
    pts.push({ x: a.x + r * Math.cos(a0 + th), y: a.y + r * Math.sin(a0 + th) })
  }
  return [line(pts, ctx.color), line([a, b], ctx.color, { dashed: true })]
}

/** Fib wedge: dua sisi dari A (ke B dan ke arah C), busur level di antara keduanya. */
export function fibWedge(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const figs: Figure[] = [line([P[0], P[1]], ctx.color)]
  if (P.length < 3) return figs
  const [a, b, c] = P
  const r = dist(a, b)
  const a1 = Math.atan2(b.y - a.y, b.x - a.x)
  let a2 = Math.atan2(c.y - a.y, c.x - a.x)
  if (a2 - a1 > Math.PI) a2 -= 2 * Math.PI
  if (a1 - a2 > Math.PI) a2 += 2 * Math.PI
  figs.push(line([a, { x: a.x + r * Math.cos(a2), y: a.y + r * Math.sin(a2) }], ctx.color))
  FIB_RINGS.slice(0, 6).forEach((lv, i) => figs.push(line(arcPoints(a.x, a.y, r * lv, r * lv, a1, a2, 32), levelColor(i + 1))))
  return figs
}
