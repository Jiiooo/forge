// Path / polyline (titik bebas, selesai dengan dobel-klik atau tombol "Selesai" di HP) dan brush (gambar bebas).
import { line, type Ctx, type Figure, type Px } from './common'

export function polyline(P: Px[], ctx: Ctx): Figure[] {
  return P.length < 2 ? [] : [line(P, ctx.color)]
}

export function brush(P: Px[], ctx: Ctx): Figure[] {
  return P.length < 2 ? [] : [line(P, ctx.color, { width: 2 })]
}

/** Ramer–Douglas–Peucker: sederhanakan goresan brush sebelum disimpan (maks 200 titik di server). */
export function simplify<T extends Px>(pts: T[], epsilon: number): T[] {
  if (pts.length < 3) return pts
  const [a, b] = [pts[0], pts[pts.length - 1]]
  let maxD = -1, idx = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perp(pts[i], a, b)
    if (d > maxD) { maxD = d; idx = i }
  }
  if (maxD <= epsilon) return [a, b]
  const left = simplify(pts.slice(0, idx + 1), epsilon)
  const right = simplify(pts.slice(idx), epsilon)
  return [...left.slice(0, -1), ...right]
}

function perp(p: Px, a: Px, b: Px): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len
}
