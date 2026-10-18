// Grup Lines: trendline, ray, info line, extended, trend angle, horizontal line/ray, vertical line, cross line.
import { barsText, extendBoth, extendRight, label, line, stroke, type Ctx, type Figure, type Px } from './common'

const two = (P: Px[]) => P.length >= 2

export function trendline(P: Px[], ctx: Ctx): Figure[] {
  return two(P) ? [line([P[0], P[1]], ctx.color, stroke(ctx))] : []
}

/** Ray: dari titik pertama melewati titik kedua sampai tepi chart. */
export function ray(P: Px[], ctx: Ctx): Figure[] {
  if (!two(P)) return []
  const dx = P[1].x - P[0].x
  const end = Math.abs(dx) < 1e-9 ? { x: P[1].x, y: P[1].y > P[0].y ? 1e5 : -1e5 } : extendRight(P[0], P[1], dx > 0 ? ctx.width : 0)
  return [line([P[0], end], ctx.color, stroke(ctx))]
}

export function extended(P: Px[], ctx: Ctx): Figure[] {
  return two(P) ? [line(extendBoth(P[0], P[1], ctx.width), ctx.color, stroke(ctx))] : []
}

/** Info line: segmen + label Δharga (%), jumlah bar/durasi, dan sudut. */
export function infoline(P: Px[], values: number[], ctx: Ctx): Figure[] {
  if (!two(P)) return []
  const d = values[1] - values[0]
  const pct = values[0] ? (d / values[0]) * 100 : 0
  const t = ctx.times ?? []
  const parts = [`${d >= 0 ? '+' : ''}${d.toFixed(ctx.digits)} (${pct.toFixed(2)}%)`]
  if (t.length >= 2 && ctx.periodMs) parts.push(barsText(t[0], t[1], ctx.periodMs))
  parts.push(`${angleDeg(P[0], P[1]).toFixed(1)}°`)
  return [line([P[0], P[1]], ctx.color, stroke(ctx)),
          label(P[1].x + 6, P[1].y, parts.join(' · '), '#fff', { baseline: 'middle', bg: ctx.color })]
}

/** Sudut garis terhadap horizontal dalam derajat (positif = naik di layar). */
export function angleDeg(a: Px, b: Px): number {
  return (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI
}

export function trendangle(P: Px[], ctx: Ctx): Figure[] {
  if (!two(P)) return []
  const ang = angleDeg(P[0], P[1])
  return [line([P[0], P[1]], ctx.color, stroke(ctx)),
          line([P[0], { x: P[0].x + 60, y: P[0].y }], ctx.color, { dashed: true }),
          label(P[0].x + 64, P[0].y, `${ang.toFixed(1)}°`, ctx.color, { baseline: 'middle' })]
}

export function hline(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [line([{ x: 0, y: P[0].y }, { x: ctx.width, y: P[0].y }], ctx.color, stroke(ctx))] : []
}

export function hray(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [line([P[0], { x: ctx.width, y: P[0].y }], ctx.color, stroke(ctx))] : []
}

export function vline(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [line([{ x: P[0].x, y: 0 }, { x: P[0].x, y: ctx.height }], ctx.color, stroke(ctx))] : []
}

export function crossline(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [...hline(P, ctx), ...vline(P, ctx)] : []
}
