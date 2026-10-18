// Path / polyline (titik bebas, selesai dengan dobel-klik atau tombol "Selesai" di HP) dan brush (gambar bebas).
import { alpha, arcPoints, dist, fillPolygon, line, mid, stroke, type Ctx, type Figure, type Px } from './common'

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

// ---------- batch 3d: bentuk & kuas lainnya ----------
const FILL = 0.18

/** Highlighter: goresan lebar semi-transparan (warna bawaan kuning). */
export function highlighter(P: Px[], ctx: Ctx): Figure[] {
  const c = ctx.color === '#2962ff' ? '#ffeb3b' : ctx.color
  return P.length < 2 ? [] : [line(P, alpha(c, 0.35), { width: 6 + 4 * (ctx.lineWidth ?? 1) })]
}

/** Dua sisi kepala panah di ujung b (arah a → b). */
export function arrowHead(a: Px, b: Px, size: number): Px[] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x)
  return [
    { x: b.x - size * Math.cos(ang - Math.PI / 7), y: b.y - size * Math.sin(ang - Math.PI / 7) },
    b,
    { x: b.x - size * Math.cos(ang + Math.PI / 7), y: b.y - size * Math.sin(ang + Math.PI / 7) },
  ]
}

export function arrow(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  return [line([P[0], P[1]], ctx.color, stroke(ctx)), line(arrowHead(P[0], P[1], 8 + 2 * (ctx.lineWidth ?? 1)), ctx.color, stroke(ctx))]
}

/** Arrow mark up/down: panah tebal di bawah (up) atau di atas (down) titik. */
export function arrowMark(P: Px[], ctx: Ctx, dir: 'up' | 'down'): Figure[] {
  if (!P.length) return []
  const { x, y } = P[0], s = dir === 'up' ? 1 : -1, k = 1 + 0.3 * ((ctx.lineWidth ?? 1) - 1)
  const pts = [[0, 0], [9, 10], [4, 10], [4, 22], [-4, 22], [-4, 10], [-9, 10]].map(([dx, dy]) => ({ x: x + dx * k, y: y + s * dy * k }))
  return [fillPolygon(pts, ctx.color)]
}

const closed = (pts: Px[], ctx: Ctx): Figure[] => [fillPolygon(pts, alpha(ctx.color, FILL)), line([...pts, pts[0]], ctx.color, stroke(ctx))]

export function rect(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  return closed([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], ctx)
}

/** Rotated rectangle: sisi AB, lebar = jarak tegak lurus titik C ke AB. */
export function rotrect(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  if (P.length < 3) return [line([P[0], P[1]], ctx.color, stroke(ctx))]
  const [a, b, c] = P
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L
  const h = (c.x - a.x) * nx + (c.y - a.y) * ny
  return closed([a, b, { x: b.x + nx * h, y: b.y + ny * h }, { x: a.x + nx * h, y: a.y + ny * h }], ctx)
}

export function circle(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const r = dist(P[0], P[1])
  return closed(arcPoints(P[0].x, P[0].y, r, r, 0, Math.PI * 2, 72).slice(0, -1), ctx)
}

/** Ellipse di dalam kotak AB. */
export function ellipse(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const m = mid(P[0], P[1])
  return closed(arcPoints(m.x, m.y, Math.abs(P[1].x - P[0].x) / 2, Math.abs(P[1].y - P[0].y) / 2, 0, Math.PI * 2, 72).slice(0, -1), ctx)
}

export function triangle(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  return P.length < 3 ? [line(P, ctx.color, stroke(ctx))] : closed(P.slice(0, 3), ctx)
}

/** Polyline (titik bebas): tertutup dan diisi bila lebih dari dua titik. */
export function polygon(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  return P.length < 3 ? [line(P, ctx.color, stroke(ctx))] : closed(P, ctx)
}

/** Titik kurva kuadratik A → B dengan titik kendali C. */
export function quad(a: Px, b: Px, c: Px, n = 32): Px[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t
    return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y }
  })
}

export function curve(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  return [line(P.length < 3 ? [P[0], P[1]] : quad(P[0], P[1], P[2]), ctx.color, stroke(ctx))]
}

/** Arc: kurva kuadratik tertutup (segmen) dan diisi. */
export function arc(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  return P.length < 3 ? [line([P[0], P[1]], ctx.color, stroke(ctx))] : closed(quad(P[0], P[1], P[2]), ctx)
}

/** Double curve: kurva-S kubik; kendali kedua dicerminkan terhadap titik tengah AB. */
export function dcurve(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  if (P.length < 3) return [line([P[0], P[1]], ctx.color, stroke(ctx))]
  const [a, b, c1] = P
  const m = mid(a, b), c2 = { x: 2 * m.x - c1.x, y: 2 * m.y - c1.y }
  const pts = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40, u = 1 - t
    return { x: u ** 3 * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * b.x,
             y: u ** 3 * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * b.y }
  })
  return [line(pts, ctx.color, stroke(ctx))]
}
