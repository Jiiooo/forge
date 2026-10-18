// Gann box, Gann square, Gann fan (2 titik: sudut kotak / titik asal dan skala 1×1).
import { arcPoints, extendRight, label, levelColor, line, type Ctx, type Figure, type Px } from './common'

export const GANN_BOX_LEVELS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]
export const GANN_FAN: [number, number][] = [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]]

/** Gann box: grid level waktu (vertikal) dan harga (horizontal) di dalam kotak AB, plus dua diagonal. */
export function gannBox(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const w = b.x - a.x, h = b.y - a.y
  const figs: Figure[] = []
  GANN_BOX_LEVELS.forEach((lv, i) => {
    figs.push(line([{ x: a.x + w * lv, y: a.y }, { x: a.x + w * lv, y: b.y }], levelColor(i)))
    figs.push(line([{ x: a.x, y: a.y + h * lv }, { x: b.x, y: a.y + h * lv }], levelColor(i)))
    figs.push(label(Math.min(a.x, b.x) - 3, a.y + h * lv, String(lv), levelColor(i), { align: 'right', baseline: 'middle' }))
  })
  figs.push(line([a, b], ctx.color, { dashed: true }), line([{ x: a.x, y: b.y }, { x: b.x, y: a.y }], ctx.color, { dashed: true }))
  return figs
}

/** Gann square: kotak dibagi tiga, dua diagonal, dan dua busur seperempat elips dari sudut bawah. */
export function gannSquare(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const c = ctx.color
  const w = b.x - a.x, h = b.y - a.y
  const figs: Figure[] = [line([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a], c)]
  for (const f of [1 / 3, 2 / 3]) {
    figs.push(line([{ x: a.x + w * f, y: a.y }, { x: a.x + w * f, y: b.y }], c))
    figs.push(line([{ x: a.x, y: a.y + h * f }, { x: b.x, y: a.y + h * f }], c))
  }
  figs.push(line([a, b], c, { dashed: true }), line([{ x: a.x, y: b.y }, { x: b.x, y: a.y }], c, { dashed: true }))
  // busur dari sudut (A.x, B.y) ke arah kotak
  const sx = Math.sign(w) || 1, sy = Math.sign(-h) || 1
  for (const f of [0.5, 1]) {
    const pts = arcPoints(0, 0, Math.abs(w) * f, Math.abs(h) * f, 0, Math.PI / 2, 24)
      .map((p) => ({ x: a.x + sx * p.x, y: b.y + sy * p.y }))
    figs.push(line(pts, c))
  }
  return figs
}

/** Gann fan: sinar dari A dengan rasio waktu×harga (1×8 … 8×1); 1×1 melalui B. */
export function gannFan(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const dx = b.x - a.x, dy = b.y - a.y
  const figs: Figure[] = []
  GANN_FAN.forEach(([t, p], i) => {
    const q = { x: a.x + dx * Math.min(1, t / p), y: a.y + dy * Math.min(1, p / t) }
    figs.push(line([a, extendRight(a, q, ctx.width)], levelColor(i)))
    figs.push(label(q.x + 4, q.y, `${t}x${p}`, levelColor(i), { baseline: 'middle' }))
  })
  return figs
}
