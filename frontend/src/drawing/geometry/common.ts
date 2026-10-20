// Tipe dan helper bersama untuk geometri alat gambar (murni: tanpa kanvas, bisa dites di jsdom).
// Setiap alat: (pts piksel, nilai titik, konteks) → figure KLineChart (line/polygon/rect/text/...).
import type { OverlayFigure } from 'klinecharts'
import type { ProfileState } from '../tickProfile'

export type Figure = OverlayFigure
export interface Px { x: number; y: number }

export interface Ctx {
  width: number                    // lebar area gambar (bounding.width)
  height: number
  priceToY: (price: number) => number
  digits: number
  color: string
  lineWidth?: number               // gaya dari properti gambar (bawaan 1)
  dashed?: boolean
  text?: string                    // alat teks/catatan
  times?: number[]                 // waktu UTC ms setiap titik (alat ukur: jumlah bar, durasi)
  periodMs?: number                // lama satu bar timeframe yang tampil
  series?: (t0: number, t1: number) => Px[]   // titik close (piksel) bar di antara dua waktu (regression trend)
  extra?: string                   // label tambahan tidak tersimpan (Long/Short: risiko & lot)
  bars?: (t0: number, t1: number) => { t: number; x: number; o: number; h: number; l: number; c: number; v: number }[]
                                   // bar (x piksel + OHLCV) di antara dua waktu: bars pattern, AVWAP, volume profile
  profile?: ProfileState | null    // volume profile tick (T5-5): status muat/data/error dari cache
  barSpace?: number                // lebar satu bar dalam piksel
}

/** Gaya garis utama alat dari properti gambar. */
export const stroke = (ctx: Ctx) => ({ width: ctx.lineWidth ?? 1, dashed: ctx.dashed ?? false })

export const DEFAULT_COLOR = '#2962ff'

export const line = (coordinates: Px[], color: string, opts: { width?: number; dashed?: boolean } = {}): Figure => ({
  type: 'line', attrs: { coordinates },
  styles: { color, size: opts.width ?? 1, style: opts.dashed ? 'dashed' : 'solid', dashedValue: [4, 3] },
})

export const fillPolygon = (coordinates: Px[], color: string): Figure => ({
  type: 'polygon', attrs: { coordinates }, styles: { style: 'fill', color },
})

export const label = (x: number, y: number, text: string, color: string,
                      opts: { align?: 'left' | 'right' | 'center'; baseline?: 'top' | 'bottom' | 'middle'; bg?: string } = {}): Figure => ({
  type: 'text', ignoreEvent: true,
  attrs: { x, y, text, align: opts.align ?? 'left', baseline: opts.baseline ?? 'bottom' },
  styles: { color, size: 11, backgroundColor: opts.bg ?? 'transparent', paddingLeft: 2, paddingRight: 2, paddingTop: 1, paddingBottom: 1 },
})

/** Perpanjang garis A→B ke kanan sampai tepi x = width (untuk ray/median pitchfork). */
export function extendRight(a: Px, b: Px, width: number): Px {
  const dx = b.x - a.x
  if (Math.abs(dx) < 1e-9) return { x: b.x, y: b.y }
  const k = (b.y - a.y) / dx
  const x = dx > 0 ? width : 0
  return { x, y: a.y + k * (x - a.x) }
}

/** Perpanjang garis melalui A dan B ke dua arah sampai x = 0 dan x = width (extended line). */
export function extendBoth(a: Px, b: Px, width: number): [Px, Px] {
  const dx = b.x - a.x
  if (Math.abs(dx) < 1e-9) return [{ x: a.x, y: -1e5 }, { x: a.x, y: 1e5 }]
  const k = (b.y - a.y) / dx
  return [{ x: 0, y: a.y + k * (0 - a.x) }, { x: width, y: a.y + k * (width - a.x) }]
}

/** Format durasi bar untuk label alat ukur, mis. "12 bar, 3j 0m". */
export function barsText(t0: number, t1: number, periodMs: number): string {
  const ms = Math.abs(t1 - t0)
  const bars = periodMs > 0 ? Math.round(ms / periodMs) : 0
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000)
  const dur = d > 0 ? `${d}h ${h}j` : `${h}j ${m}m`
  return `${bars} bar, ${dur}`
}

/** Warna hex → rgba dengan alpha (untuk isian). */
export function alpha(hex: string, a: number): string {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/** Batas jumlah gambar per simbol; di atasnya label harga/persen pada garis & fib tidak digambar (mitigasi kinerja spike 3a). */
export const DENSE_AT = 150
/** Alat yang labelnya adalah isi utamanya: labelnya tetap digambar saat padat. */
const LABEL_TOOLS = new Set(['forecast', 'volprofile', 'tickprofile', 'avwap', 'text', 'note', 'pricelabel', 'anchoredtext', 'pricenote', 'callout', 'comment', 'signpost', 'table', 'pricerange', 'daterange', 'dprange', 'infoline', 'icon',
  'xabcd', 'cypher', 'headshoulders', 'abcd', 'trianglepat', 'threedrives', 'elliott5', 'elliottabc', 'elliotttri', 'elliottwxy', 'elliottwxyxz'])
export function thinLabels(tool: string, figures: Figure[], count: number): Figure[] {
  if (count <= DENSE_AT || LABEL_TOOLS.has(tool)) return figures
  return figures.filter((f) => f.type !== 'text')
}

/** Titik-titik busur elips (cx, cy, rx, ry) dari sudut a0 ke a1 (radian), untuk lingkaran/busur/spiral sebagai polyline. */
export function arcPoints(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 48): Px[] {
  const out: Px[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    out.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) })
  }
  return out
}

export const dist = (a: Px, b: Px) => Math.hypot(b.x - a.x, b.y - a.y)
export const mid = (a: Px, b: Px): Px => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
/** Warna level (fib/gann), berulang. */
export const LEVEL_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#9c27b0', '#e91e63']
export const levelColor = (i: number) => LEVEL_COLORS[i % LEVEL_COLORS.length]
