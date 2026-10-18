// Channels (3 titik kecuali regression): parallel, flat top/bottom, disjoint, regression trend (2 titik, dari data bar).
import { alpha, fillPolygon, line, mid, stroke, type Ctx, type Figure, type Px } from './common'

/** Parallel channel: garis AB, garis sejajar melalui C, garis tengah putus-putus. */
export function parallel(P: Px[], ctx: Ctx): Figure[] {
  const c = ctx.color, s = stroke(ctx)
  if (P.length < 2) return []
  if (P.length === 2) return [line([P[0], P[1]], c, s)]
  const [a, b, q] = P
  const k = (b.y - a.y) / ((b.x - a.x) || 1)
  const dy = q.y - (a.y + k * (q.x - a.x))
  const a2 = { x: a.x, y: a.y + dy }, b2 = { x: b.x, y: b.y + dy }
  return [
    fillPolygon([a, b, b2, a2], alpha(c, 0.1)),
    line([a, b], c, s), line([a2, b2], c, s),
    line([mid(a, a2), mid(b, b2)], c, { dashed: true }),
  ]
}

/** Flat top/bottom: garis AB miring, sisi lain datar pada harga C. */
export function flattop(P: Px[], ctx: Ctx): Figure[] {
  const c = ctx.color, s = stroke(ctx)
  if (P.length < 2) return []
  if (P.length === 2) return [line([P[0], P[1]], c, s)]
  const [a, b, q] = P
  const a2 = { x: a.x, y: q.y }, b2 = { x: b.x, y: q.y }
  return [fillPolygon([a, b, b2, a2], alpha(c, 0.1)), line([a, b], c, s), line([a2, b2], c, s)]
}

/** Disjoint channel: sisi kedua mulai di harga C dengan kemiringan berlawanan dari AB. */
export function disjoint(P: Px[], ctx: Ctx): Figure[] {
  const c = ctx.color, s = stroke(ctx)
  if (P.length < 2) return []
  if (P.length === 2) return [line([P[0], P[1]], c, s)]
  const [a, b, q] = P
  const a2 = { x: a.x, y: q.y }, b2 = { x: b.x, y: q.y - (b.y - a.y) }
  return [fillPolygon([a, b, b2, a2], alpha(c, 0.1)), line([a, b], c, s), line([a2, b2], c, s)]
}

/** Regresi linear y = m·x + b atas titik (piksel); sd = simpangan baku residu. */
export function linreg(pts: Px[]): { m: number; b: number; sd: number } | null {
  const n = pts.length
  if (n < 2) return null
  let sx = 0, sy = 0, sxy = 0, sxx = 0
  for (const p of pts) { sx += p.x; sy += p.y; sxy += p.x * p.y; sxx += p.x * p.x }
  const den = n * sxx - sx * sx
  if (Math.abs(den) < 1e-9) return null
  const m = (n * sxy - sx * sy) / den, b = (sy - m * sx) / n
  let ss = 0
  for (const p of pts) ss += (p.y - (m * p.x + b)) ** 2
  return { m, b, sd: Math.sqrt(ss / n) }
}

/** Regression trend (2 titik = rentang waktu): garis regresi close + pita ±2 simpangan baku. */
export function regression(P: Px[], ctx: Ctx): Figure[] {
  const c = ctx.color
  if (P.length < 2) return []
  const t = ctx.times ?? []
  const pts = ctx.series && t.length >= 2 ? ctx.series(Math.min(t[0], t[1]), Math.max(t[0], t[1])) : []
  const r = linreg(pts)
  if (!r) return [line([P[0], P[1]], c, { dashed: true })]
  const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x))
  const y = (x: number, o: number) => r.m * x + r.b + o
  const dev = 2 * r.sd
  return [
    fillPolygon([{ x: x0, y: y(x0, -dev) }, { x: x1, y: y(x1, -dev) }, { x: x1, y: y(x1, dev) }, { x: x0, y: y(x0, dev) }], alpha(c, 0.1)),
    line([{ x: x0, y: y(x0, 0) }, { x: x1, y: y(x1, 0) }], '#f23645', stroke(ctx)),
    line([{ x: x0, y: y(x0, -dev) }, { x: x1, y: y(x1, -dev) }], c),
    line([{ x: x0, y: y(x0, dev) }, { x: x1, y: y(x1, dev) }], c),
  ]
}
