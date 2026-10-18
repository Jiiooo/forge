// Grup Text & Annotation (MVP): text, note (kotak berlatar), price label (harga di titik).
import { label, line, type Ctx, type Figure, type Px } from './common'

export function text(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [label(P[0].x, P[0].y, ctx.text || 'Teks', ctx.color, { baseline: 'middle' })] : []
}

export function note(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [label(P[0].x, P[0].y, ctx.text || 'Catatan', '#fff', { baseline: 'middle', bg: ctx.color })] : []
}

/** Price label: penunjuk dari titik ke label berisi harga titik itu. */
export function pricelabel(P: Px[], values: number[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  const tip = { x: P[0].x + 14, y: P[0].y - 14 }
  return [line([P[0], tip], ctx.color),
          label(tip.x, tip.y, values[0].toFixed(ctx.digits), '#fff', { baseline: 'middle', bg: ctx.color })]
}
