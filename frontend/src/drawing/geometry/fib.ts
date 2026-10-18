// Fibonacci retracement (2 titik) dan trend-based extension (3 titik).
// Retracement seperti TradingView: level 0 di titik kedua (B), level 1 di titik pertama (A).
// Extension: level diproyeksikan dari titik C sejauh (B − A) × level.
import { alpha, fillPolygon, label, line, type Ctx, type Figure, type Px } from './common'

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
