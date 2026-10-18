// Grup Measure: price range, date range, date & price range (juga dipakai Ruler / Shift+klik).
import { alpha, barsText, fillPolygon, label, line, type Ctx, type Figure, type Px } from './common'

const UP = '#2962ff', DOWN = '#f23645'

export function priceDelta(values: number[], digits: number): string {
  const d = values[1] - values[0]
  const pct = values[0] ? (d / values[0]) * 100 : 0
  return `${d >= 0 ? '+' : ''}${d.toFixed(digits)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`
}

function box(P: Px[], color: string): Figure {
  const [a, b] = P
  return fillPolygon([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], alpha(color, 0.15))
}

export function pricerange(P: Px[], values: number[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const color = values[1] >= values[0] ? UP : DOWN
  const mx = (P[0].x + P[1].x) / 2
  return [box(P, color), line([{ x: mx, y: P[0].y }, { x: mx, y: P[1].y }], color),
          label(mx, P[1].y + (P[1].y < P[0].y ? -4 : 14), priceDelta(values, ctx.digits), '#fff', { align: 'center', bg: color })]
}

export function daterange(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const t = ctx.times ?? []
  const my = (P[0].y + P[1].y) / 2
  const txt = t.length >= 2 && ctx.periodMs ? barsText(t[0], t[1], ctx.periodMs) : ''
  return [box(P, UP), line([{ x: P[0].x, y: my }, { x: P[1].x, y: my }], UP),
          label((P[0].x + P[1].x) / 2, Math.max(P[0].y, P[1].y) + 14, txt, '#fff', { align: 'center', bg: UP })]
}

/** Date & price range = ruler: kotak + Δharga, %, jumlah bar, durasi. */
export function dprange(P: Px[], values: number[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const color = values[1] >= values[0] ? UP : DOWN
  const t = ctx.times ?? []
  const parts = [priceDelta(values, ctx.digits)]
  if (t.length >= 2 && ctx.periodMs) parts.push(barsText(t[0], t[1], ctx.periodMs))
  return [box(P, color), line([P[0], P[1]], color, { dashed: true }),
          label((P[0].x + P[1].x) / 2, Math.max(P[0].y, P[1].y) + 14, parts.join(' · '), '#fff', { align: 'center', bg: color })]
}
