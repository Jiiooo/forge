// Pola chart & Elliott (polyline berlabel, isian segitiga, neckline, rasio harga) dan Cycles (mengikuti mockup/tools.js).
import { alpha, arcPoints, extendBoth, fillPolygon, label, line, mid, stroke, type Ctx, type Figure, type Px } from './common'

export interface PatternSpec {
  labels: string[]                 // satu label per titik ('' = tanpa label); panjangnya = jumlah titik
  fill?: number[][]                // segitiga yang diisi (indeks titik)
  neck?: [number, number]          // neckline putus-putus diperpanjang dua arah
  lines?: [number, number][]       // garis tren diperpanjang dua arah
  ratios?: [number, number, number][]  // [a, b, c]: rasio |c − b| / |b − a| ditulis di tengah a–c
}

export const PATTERNS: Record<string, PatternSpec> = {
  xabcd: { labels: ['X', 'A', 'B', 'C', 'D'], fill: [[0, 1, 2], [2, 3, 4]], ratios: [[0, 1, 2], [1, 2, 3], [2, 3, 4], [0, 1, 4]] },
  cypher: { labels: ['X', 'A', 'B', 'C', 'D'], fill: [[0, 1, 2], [2, 3, 4]], ratios: [[0, 1, 2], [0, 1, 3], [0, 3, 4]] },
  headshoulders: { labels: ['', 'Left Shoulder', '', 'Head', '', 'Right Shoulder', ''], fill: [[0, 1, 2], [2, 3, 4], [4, 5, 6]], neck: [2, 4] },
  abcd: { labels: ['A', 'B', 'C', 'D'], ratios: [[0, 1, 2], [1, 2, 3]] },
  trianglepat: { labels: ['A', 'B', 'C', 'D'], fill: [[0, 1, 2], [1, 2, 3]], lines: [[0, 2], [1, 3]] },
  threedrives: { labels: ['', '1', '', '2', '', '3', ''] },
  elliott5: { labels: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'] },
  elliottabc: { labels: ['(0)', '(A)', '(B)', '(C)'] },
  elliotttri: { labels: ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)'] },
  elliottwxy: { labels: ['(0)', '(W)', '(X)', '(Y)'] },
  elliottwxyxz: { labels: ['(0)', '(W)', '(X)', '(Y)', '(X)', '(Z)'] },
}

/** Rasio retracement/ekstensi harga: |c − b| / |b − a|. */
export function priceRatio(values: number[], a: number, b: number, c: number): number {
  return Math.abs(values[c] - values[b]) / (Math.abs(values[b] - values[a]) || 1)
}

export function pattern(spec: PatternSpec, P: Px[], values: number[], ctx: Ctx): Figure[] {
  const c = ctx.color
  if (P.length < 2) return []
  const figs: Figure[] = []
  for (const tri of spec.fill ?? []) if (tri.every((i) => P[i])) figs.push(fillPolygon(tri.map((i) => P[i]), alpha(c, 0.12)))
  figs.push(line(P, c, stroke(ctx)))
  if (spec.neck && P[spec.neck[1]]) figs.push(line(extendBoth(P[spec.neck[0]], P[spec.neck[1]], ctx.width), c, { dashed: true }))
  for (const [a, b] of spec.lines ?? []) if (P[a] && P[b]) figs.push(line(extendBoth(P[a], P[b], ctx.width), c))
  for (const [a, b, q] of spec.ratios ?? []) {
    if (!P[q]) continue
    figs.push(line([P[a], P[q]], c, { dashed: true }))
    const m = mid(P[a], P[q])
    figs.push(label(m.x, m.y, priceRatio(values, a, b, q).toFixed(3), '#fff', { align: 'center', baseline: 'middle', bg: c }))
  }
  P.forEach((p, i) => {
    const text = spec.labels[i]
    if (!text) return
    const nb = P[i - 1] ?? P[i + 1]
    const up = nb ? p.y <= nb.y : true            // puncak: label di atas; lembah: di bawah
    figs.push(label(p.x, up ? p.y - 6 : p.y + 6, text, '#fff', { align: 'center', baseline: up ? 'bottom' : 'top', bg: c }))
  })
  return figs
}

/** Cyclic lines: garis vertikal berjarak tetap |B − A| mulai dari A, sampai tepi kanan. */
export function cyclic(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const dx = Math.abs(P[1].x - P[0].x)
  if (dx < 2) return [line([{ x: P[0].x, y: 0 }, { x: P[0].x, y: ctx.height }], ctx.color)]
  const figs: Figure[] = []
  for (let x = P[0].x; x <= ctx.width + 1 && figs.length < 400; x += dx) {
    if (x >= -1) figs.push(line([{ x, y: 0 }, { x, y: ctx.height }], ctx.color, stroke(ctx)))
  }
  return figs
}

/** Time cycles: setengah lingkaran berurutan dengan diameter |B − A| pada ketinggian A. */
export function timeCycles(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const d = Math.abs(P[1].x - P[0].x)
  if (d < 2) return []
  const r = d / 2, x0 = Math.min(P[0].x, P[1].x)
  const figs: Figure[] = []
  for (let cx = x0 + r; cx - r <= ctx.width && figs.length < 200; cx += d) {
    if (cx + r < 0) continue
    const pts = arcPoints(cx, P[0].y, r, r, Math.PI, Math.PI * 2, 24)
    figs.push(fillPolygon(pts, alpha(ctx.color, 0.06)), line(pts, ctx.color, stroke(ctx)))
  }
  return figs
}

/** Sine line: A = puncak/lembah, B = setengah periode berikutnya; selebar chart. */
export function sine(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const hp = P[1].x - P[0].x || 1, amp = (P[1].y - P[0].y) / 2, cy = (P[0].y + P[1].y) / 2
  const pts: Px[] = []
  for (let x = -4; x <= ctx.width + 4; x += 3) pts.push({ x, y: cy - amp * Math.cos((Math.PI * (x - P[0].x)) / hp) })
  return [line(pts, ctx.color, stroke(ctx))]
}

/** Ikon/emoji pada satu titik. */
export function icon(P: Px[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  return [{
    type: 'text', ignoreEvent: false,
    attrs: { x: P[0].x, y: P[0].y, text: ctx.text || '⭐', align: 'center', baseline: 'middle' },
    styles: { color: ctx.color, size: 12 + 6 * (ctx.lineWidth ?? 1), backgroundColor: 'transparent', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 },
  }]
}
