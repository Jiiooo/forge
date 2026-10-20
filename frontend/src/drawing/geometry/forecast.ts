// Batch 3e: Forecast, Bars pattern, Ghost feed (proyeksi) dan Anchored VWAP, Fixed range volume profile (berbasis volume).
// Alat berbasis data menerima bar (piksel x + OHLCV harga) lewat ctx.bars; harga → piksel lewat ctx.priceToY.
import { alpha, barsText, fillPolygon, label, line, stroke, type Ctx, type Figure, type Px } from './common'
import { arrowHead } from './shapes'

export interface BarPx { t: number; x: number; o: number; h: number; l: number; c: number; v: number }
const UP = '#089981', DOWN = '#f23645'

/** Forecast: panah putus-putus A → B dengan Δharga, %, dan durasi. */
export function forecast(P: Px[], values: number[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const [a, b] = P
  const dp = values[1] - values[0], up = dp >= 0
  const pct = values[0] ? (dp / values[0]) * 100 : 0
  const t = ctx.times ?? []
  const text = `${up ? '+' : ''}${dp.toFixed(ctx.digits)} (${pct.toFixed(2)}%)` +
    (t.length >= 2 ? ` · ${barsText(t[0], t[1], ctx.periodMs ?? 0)}` : '')
  return [
    line([a, b], ctx.color, { ...stroke(ctx), dashed: true }),
    line(arrowHead(a, b, 10), ctx.color, stroke(ctx)),
    label(b.x, b.y + (up ? -8 : 8), text, '#fff', { align: 'center', baseline: up ? 'bottom' : 'top', bg: up ? UP : DOWN }),
  ]
}

/** Bars pattern: salin bar di rentang A–B, geser ke kanan sepanjang rentang itu dan setinggi (close akhir − open awal). */
export function barsPattern(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const t = ctx.times ?? []
  const src = ctx.bars && t.length >= 2 ? ctx.bars(Math.min(t[0], t[1]), Math.max(t[0], t[1])) : []
  const space = ctx.barSpace ?? 8
  const frame = [{ x: P[0].x, y: P[0].y }, { x: P[1].x, y: P[0].y }, { x: P[1].x, y: P[1].y }, { x: P[0].x, y: P[1].y }]
  const figs: Figure[] = [line([...frame, frame[0]], ctx.color, { dashed: true })]
  if (src.length < 2) return figs
  const shift = src.length * space, dp = src[src.length - 1].c - src[0].o, w = Math.max(1, space * 0.6)
  for (const b of src) {
    const x = b.x + shift
    if (x < -w || x > ctx.width + w) continue
    const y = (p: number) => ctx.priceToY(p + dp)
    const top = Math.min(y(b.o), y(b.c)), h = Math.max(1, Math.abs(y(b.c) - y(b.o)))
    figs.push(line([{ x, y: y(b.h) }, { x, y: y(b.l) }], alpha(ctx.color, 0.6)))
    const body = [{ x: x - w / 2, y: top }, { x: x + w / 2, y: top }, { x: x + w / 2, y: top + h }, { x: x - w / 2, y: top + h }]
    figs.push(b.c >= b.o ? line([...body, body[0]], alpha(ctx.color, 0.6)) : fillPolygon(body, alpha(ctx.color, 0.6)))
  }
  return figs
}

/** Ghost feed: candle tiruan sepanjang jalur titik (selebar satu bar), bergerigi deterministik. */
export function ghostFeed(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const step = Math.max(4, ctx.barSpace ?? 8), w = step * 0.6
  const figs: Figure[] = [line(P, alpha(ctx.color, 0.5), { dashed: true })]
  let k = 0
  for (let s = 1; s < P.length; s++) {
    const a = P[s - 1], b = P[s], n = Math.max(1, Math.floor(Math.abs(b.x - a.x) / step))
    for (let j = 0; j < n && k < 400; j++, k++) {
      const x = a.x + ((b.x - a.x) * j) / n
      const y0 = a.y + ((b.y - a.y) * j) / n, y1 = a.y + ((b.y - a.y) * (j + 1)) / n
      const wig = Math.abs(((k * 7919) % 11) - 5) * 1.2 + 2
      const c = alpha(y1 < y0 ? UP : DOWN, 0.6)
      const top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0))
      figs.push(line([{ x, y: top - wig }, { x, y: top + h + wig }], c))
      figs.push(fillPolygon([{ x: x - w / 2, y: top }, { x: x + w / 2, y: top }, { x: x + w / 2, y: top + h }, { x: x - w / 2, y: top + h }], c))
    }
  }
  return figs
}

/** VWAP kumulatif dari bar pertama: Σ(typical × vol) / Σ vol. */
export function vwapSeries(bars: BarPx[]): number[] {
  let pv = 0, vv = 0
  return bars.map((b) => {
    pv += ((b.h + b.l + b.c) / 3) * b.v
    vv += b.v
    return vv > 0 ? pv / vv : (b.h + b.l + b.c) / 3
  })
}

/** Anchored VWAP: dari waktu titik sampai bar terakhir. */
export function avwap(P: Px[], ctx: Ctx): Figure[] {
  if (!P.length) return []
  const t0 = ctx.times?.[0]
  const bars = ctx.bars && t0 != null ? ctx.bars(t0, Number.MAX_SAFE_INTEGER) : []
  const figs: Figure[] = []
  if (bars.length >= 2) {
    const v = vwapSeries(bars)
    figs.push(line(bars.map((b, i) => ({ x: b.x, y: ctx.priceToY(v[i]) })), ctx.color, stroke(ctx)))
  }
  figs.push(label(P[0].x + 6, P[0].y + 6, 'VWAP', ctx.color, { baseline: 'top' }))
  return figs
}

export interface Profile { lo: number; step: number; up: number[]; down: number[]; poc: number }

/** Volume per level harga (titik tengah bar), dipisah bar naik/turun; poc = indeks level volume terbesar. */
export function volumeProfile(bars: Pick<BarPx, 'o' | 'h' | 'l' | 'c' | 'v'>[], rows = 24): Profile | null {
  if (bars.length < 2) return null
  const lo = Math.min(...bars.map((b) => b.l)), hi = Math.max(...bars.map((b) => b.h))
  const step = (hi - lo) / rows || 1
  const up = new Array<number>(rows).fill(0), down = new Array<number>(rows).fill(0)
  for (const b of bars) {
    const k = Math.min(rows - 1, Math.max(0, Math.floor(((b.h + b.l) / 2 - lo) / step)))
    if (b.c >= b.o) up[k] += b.v
    else down[k] += b.v
  }
  const tot = up.map((u, k) => u + down[k])
  return { lo, step, up, down, poc: tot.indexOf(Math.max(...tot)) }
}

/** Volume profile tick (T5-5): histogram dari server; value area lebih terang, garis POC, label bila volume = jumlah tick. */
export function tickProfile(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x)
  const yTop = Math.min(P[0].y, P[1].y)
  const pr = ctx.profile
  const frame = [{ x: x0, y: P[0].y }, { x: x1, y: P[0].y }]
  if (!pr || pr.status === 'loading') return [line(frame, ctx.color, { dashed: true }), label(x0 + 4, yTop - 2, 'Memuat…', ctx.color)]
  if (pr.status === 'error') return [line(frame, DOWN, { dashed: true }), label(x0 + 4, yTop - 2, 'Gagal memuat profil', DOWN)]
  const d = pr.data
  if (!d.bins.length) return [line(frame, ctx.color, { dashed: true }), label(x0 + 4, yTop - 2, 'Tidak ada tick', ctx.color)]
  const mx = Math.max(...d.bins.map((b) => b.vol)) || 1, W = (x1 - x0) * 0.5
  const figs: Figure[] = []
  d.bins.forEach((b, k) => {
    if (b.vol <= 0) return
    const ya = ctx.priceToY(b.hi) + 0.5, yb = ctx.priceToY(b.lo) - 0.5, w = (b.vol / mx) * W
    const inVA = d.va_lo_index !== null && d.va_hi_index !== null && k >= d.va_lo_index && k <= d.va_hi_index
    const box = [{ x: x0, y: ya }, { x: x0 + w, y: ya }, { x: x0 + w, y: yb }, { x: x0, y: yb }]
    figs.push(fillPolygon(box, alpha(ctx.color, inVA ? 0.55 : 0.22)))
  })
  if (d.poc_index !== null) {
    const b = d.bins[d.poc_index]
    const py = ctx.priceToY((b.lo + b.hi) / 2)
    figs.push(line([{ x: x0, y: py }, { x: x1, y: py }], DOWN), label(x1 + 4, py, 'POC', DOWN, { baseline: 'middle' }))
  }
  if (d.volume_kind === 'tick_count') figs.push(label(x0 + 4, yTop - 2, 'tick count', ctx.color))
  return figs
}

/** Fixed range volume profile: histogram dari tepi kiri rentang, lebar maks setengah rentang, garis POC merah. */
export function volProfile(P: Px[], ctx: Ctx): Figure[] {
  if (P.length < 2) return []
  const t = ctx.times ?? []
  const bars = ctx.bars && t.length >= 2 ? ctx.bars(Math.min(t[0], t[1]), Math.max(t[0], t[1])) : []
  const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x)
  const pr = volumeProfile(bars)
  if (!pr) return [line([{ x: x0, y: P[0].y }, { x: x1, y: P[0].y }], ctx.color, { dashed: true })]
  const tot = pr.up.map((u, k) => u + pr.down[k])
  const mx = Math.max(...tot) || 1, W = (x1 - x0) * 0.5
  const figs: Figure[] = []
  const box = (xa: number, xb: number, ya: number, yb: number) => [{ x: xa, y: ya }, { x: xb, y: ya }, { x: xb, y: yb }, { x: xa, y: yb }]
  pr.up.forEach((u, k) => {
    const ya = ctx.priceToY(pr.lo + pr.step * (k + 1)) + 0.5, yb = ctx.priceToY(pr.lo + pr.step * k) - 0.5
    const wu = (u / mx) * W, wd = (pr.down[k] / mx) * W
    if (wu > 0) figs.push(fillPolygon(box(x0, x0 + wu, ya, yb), alpha(UP, 0.45)))
    if (wd > 0) figs.push(fillPolygon(box(x0 + wu, x0 + wu + wd, ya, yb), alpha(DOWN, 0.45)))
  })
  const py = ctx.priceToY(pr.lo + pr.step * (pr.poc + 0.5))
  figs.push(line([{ x: x0, y: py }, { x: x1, y: py }], DOWN), label(x1 + 4, py, 'POC', DOWN, { baseline: 'middle' }))
  return figs
}
