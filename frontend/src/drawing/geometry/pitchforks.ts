// Andrews pitchfork (3 titik): median dari pivot A melalui titik tengah BC, dua tine sejajar median melalui B dan C.
import { alpha, extendRight, fillPolygon, line, type Ctx, type Figure, type Px } from './common'

export function pitchfork(P: Px[], ctx: Ctx): Figure[] {
  const c = ctx.color
  if (P.length < 2) return []
  if (P.length === 2) return [line([P[0], P[1]], c)]
  const [a, b, cc] = P
  const m = { x: (b.x + cc.x) / 2, y: (b.y + cc.y) / 2 }
  const end = extendRight(a, m, ctx.width)
  const dx = end.x - m.x, dy = end.y - m.y            // arah median, dipakai tine agar sejajar
  const tb = { x: b.x + dx, y: b.y + dy }
  const tc = { x: cc.x + dx, y: cc.y + dy }
  return [
    fillPolygon([b, tb, tc, cc], alpha(c, 0.08)),
    line([a, end], c),
    line([b, tb], c),
    line([cc, tc], c),
    line([b, cc], c, { dashed: true }),
  ]
}

/** Titik ujung median (untuk tes): melalui titik tengah BC. */
export function medianMid(P: Px[]): Px {
  return { x: (P[1].x + P[2].x) / 2, y: (P[1].y + P[2].y) / 2 }
}
