// Grup Text & Annotation (MVP): text, note (kotak berlatar), price label (harga di titik).
import { alpha, fillPolygon, label, line, type Ctx, type Figure, type Px } from './common'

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

// ---------- batch 3d: teks & anotasi lainnya ----------
/** Perkiraan lebar teks 11 px (tanpa kanvas): cukup untuk lebar kolom tabel. */
export const textWidth = (t: string) => Math.max(...t.split('\n').map((r) => [...r].length)) * 6.6 + 8

export function anchoredtext(P: Px[], ctx: Ctx): Figure[] {
  return P.length ? [label(P[0].x, P[0].y, `📌 ${ctx.text || 'Teks'}`, ctx.color, { baseline: 'middle', bg: alpha('#131722', 0.8) })] : []
}

/** Price note (2 titik): titik harga → label berisi harga titik pertama dan teks. */
export function pricenote(P: Px[], values: number[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const t = values[0].toFixed(ctx.digits) + (ctx.text ? ` · ${ctx.text}` : '')
  return [line([P[0], P[1]], ctx.color),
          label(P[1].x, P[1].y, t, '#fff', { baseline: 'middle', align: P[1].x < P[0].x ? 'right' : 'left', bg: ctx.color })]
}

/** Callout (2 titik): kotak teks di B dengan ekor segitiga ke A. */
export function callout(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  return [fillPolygon([a, { x: b.x - 6, y: b.y }, { x: b.x + 6, y: b.y }], ctx.color),
          label(b.x, b.y, ctx.text || 'Callout', '#fff', { align: 'center', baseline: 'middle', bg: ctx.color })]
}

/** Comment: gelembung di atas titik dengan ekor ke titik. */
export function comment(P: Px[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  const { x, y } = P[0]
  return [fillPolygon([{ x, y }, { x: x + 6, y: y - 22 }, { x: x + 16, y: y - 22 }], ctx.color),
          label(x, y - 22, ctx.text || 'Komentar', '#fff', { baseline: 'bottom', bg: ctx.color })]
}

/** Signpost: tiang 60 px dengan papan teks di atas. */
export function signpost(P: Px[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  const { x, y } = P[0], top = y - 60
  return [line([{ x, y }, { x, y: top }], ctx.color),
          label(x, top, ctx.text || 'Signpost', '#fff', { align: 'center', baseline: 'bottom', bg: ctx.color })]
}

/** Flag mark: tiang dengan bendera segitiga. */
export function flag(P: Px[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  const { x, y } = P[0]
  return [line([{ x, y }, { x, y: y - 26 }], ctx.color, { width: 2 }),
          fillPolygon([{ x, y: y - 26 }, { x: x + 18, y: y - 21 }, { x, y: y - 15 }], ctx.color)]
}

/** Table: teks "a|b;c|d" → baris (;) dan kolom (|), baris pertama sebagai judul. */
export function parseTable(t: string | undefined): string[][] {
  return (t || 'Level|Harga;Support|-;Resist|-').split(';').map((r) => r.split('|').map((c) => c.trim()))
}

export function table(P: Px[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  const rows = parseTable(ctx.text)
  const cols = Math.max(...rows.map((r) => r.length))
  const cw = Array.from({ length: cols }, (_, c) => Math.max(...rows.map((r) => textWidth(r[c] ?? ''))) + 8)
  const rh = 20, W = cw.reduce((s, w) => s + w, 0), H = rows.length * rh
  const { x, y } = P[0]
  const box = (y0: number, h: number) => [{ x, y: y0 }, { x: x + W, y: y0 }, { x: x + W, y: y0 + h }, { x, y: y0 + h }]
  const figs: Figure[] = [fillPolygon(box(y, H), alpha('#131722', 0.92)), fillPolygon(box(y, rh), alpha(ctx.color, 0.35)),
                          line([...box(y, H), { x, y }], ctx.color)]
  rows.forEach((r, i) => {
    let cx = x
    r.forEach((cell, c) => { figs.push(label(cx + 6, y + i * rh + rh / 2, cell, '#d1d4dc', { baseline: 'middle' })); cx += cw[c] })
    if (i) figs.push(line([{ x, y: y + i * rh }, { x: x + W, y: y + i * rh }], ctx.color))
  })
  return figs
}
