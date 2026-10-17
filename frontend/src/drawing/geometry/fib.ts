// Fibonacci retracement (2 titik). Seperti TradingView: level 0 di titik kedua (B), level 1 di titik pertama (A).
import { alpha, fillPolygon, label, line, type Ctx, type Figure, type Px } from './common'

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
export const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86']

export function fibPrice(a: number, b: number, level: number): number {
  return b + (a - b) * level
}

export function fibRetracement(P: Px[], values: number[], ctx: Ctx, levels = FIB_LEVELS): Figure[] {
  if (P.length < 2 || values.length < 2) return []
  const [a, b] = P
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x)
  const figs: Figure[] = [line([a, b], '#787b86', { dashed: true })]
  const rows = levels.map((lv, i) => {
    const price = fibPrice(values[0], values[1], lv)
    return { lv, price, y: ctx.priceToY(price), color: FIB_COLORS[i % FIB_COLORS.length] }
  })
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
