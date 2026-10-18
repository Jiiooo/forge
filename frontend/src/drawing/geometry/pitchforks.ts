// Pitchfork (3 titik): median dari titik asal melalui titik tengah BC, dua tine sejajar median melalui B dan C.
// Varian hanya beda titik asal: Andrews = A, Schiff = (A.x, tengah harga AB), Modified Schiff = tengah AB,
// Inside = tengah antara A dan tengah BC.
import { alpha, extendRight, fillPolygon, line, mid, stroke, type Ctx, type Figure, type Px } from './common'

export type ForkKind = 'pitchfork' | 'schiff' | 'mschiff' | 'insidefork'

export function forkOrigin(kind: ForkKind, P: Px[]): Px {
  const [a, b, c] = P
  switch (kind) {
    case 'schiff': return { x: a.x, y: (a.y + b.y) / 2 }
    case 'mschiff': return mid(a, b)
    case 'insidefork': return mid(a, mid(b, c))
    default: return a
  }
}

export function pitchfork(P: Px[], ctx: Ctx, kind: ForkKind = 'pitchfork'): Figure[] {
  const c = ctx.color, s = stroke(ctx)
  if (P.length < 2) return []
  if (P.length === 2) return [line([P[0], P[1]], c, s)]
  const [a, b, cc] = P
  const o = forkOrigin(kind, P)
  const m = mid(b, cc)
  const end = extendRight(o, m, ctx.width)
  const dx = end.x - m.x, dy = end.y - m.y            // arah median, dipakai tine agar sejajar
  const tb = { x: b.x + dx, y: b.y + dy }
  const tc = { x: cc.x + dx, y: cc.y + dy }
  const figs = [
    fillPolygon([b, tb, tc, cc], alpha(c, 0.08)),
    line([o, end], '#f23645', s),
    line([b, tb], c, s),
    line([cc, tc], c, s),
    line([b, cc], c, { dashed: true }),
  ]
  if (o !== a) figs.push(line([a, o], c, { dashed: true }))
  return figs
}

/** Titik ujung median (untuk tes): melalui titik tengah BC. */
export function medianMid(P: Px[]): Px {
  return mid(P[1], P[2])
}
