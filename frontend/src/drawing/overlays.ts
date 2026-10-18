// Alat gambar sebagai overlay KLineChart, didaftarkan dari katalog. Geometri murni ada di geometry/*.ts.
import { registerOverlay, type OverlayCreateFiguresCallbackParams, type Period } from 'klinecharts'
import { TOOLS } from './catalog'
import { DEFAULT_COLOR, thinLabels, type Ctx, type Figure, type Px } from './geometry/common'
import { fibExtension, fibRetracement } from './geometry/fib'
import { crossline, extended, hline, hray, infoline, ray, trendangle, trendline, vline } from './geometry/lines'
import { daterange, dprange, pricerange } from './geometry/measure'
import { pitchfork } from './geometry/pitchforks'
import { longShort } from './geometry/projection'
import { brush, polyline } from './geometry/shapes'
import { note, pricelabel, text } from './geometry/text'

export interface DrawStyle { color: string; width: number; dashed: boolean; text?: string }
export const DEFAULT_STYLE: DrawStyle = { color: DEFAULT_COLOR, width: 1, dashed: false }

export interface DrawExtend { style?: Partial<DrawStyle>; digits?: number }

export const overlayName = (tool: string) => `td_${tool}`
export const toolOfOverlay = (name: string) => (name.startsWith('td_') ? name.slice(3) : null)
const FREE_STEPS = 201   // KLineChart butuh totalStep tetap; path selesai lewat dobel-klik/forceComplete (maks 200 titik)

type Draw = (P: Px[], values: number[], ctx: Ctx) => Figure[]
const DRAW: Record<string, Draw> = {
  trendline: (P, _v, c) => trendline(P, c),
  ray: (P, _v, c) => ray(P, c),
  infoline: (P, v, c) => infoline(P, v, c),
  extended: (P, _v, c) => extended(P, c),
  trendangle: (P, _v, c) => trendangle(P, c),
  hline: (P, _v, c) => hline(P, c),
  hray: (P, _v, c) => hray(P, c),
  vline: (P, _v, c) => vline(P, c),
  crossline: (P, _v, c) => crossline(P, c),
  pitchfork: (P, _v, c) => pitchfork(P, c),
  fibret: (P, v, c) => fibRetracement(P, v, c),
  fibext: (P, v, c) => fibExtension(P, v, c),
  long: (P, v, c) => longShort('buy', P, v, c),
  short: (P, v, c) => longShort('sell', P, v, c),
  pricerange: (P, v, c) => pricerange(P, v, c),
  daterange: (P, _v, c) => daterange(P, c),
  dprange: (P, v, c) => dprange(P, v, c),
  path: (P, _v, c) => polyline(P, c),
  brush: (P, _v, c) => brush(P, c),
  text: (P, _v, c) => text(P, c),
  note: (P, _v, c) => note(P, c),
  pricelabel: (P, v, c) => pricelabel(P, v, c),
}

// Alat selebar chart tidak pernah di-cull; alat yang memanjang ke kanan tidak di-cull dari kiri.
const FULL_WIDTH = new Set(['hline', 'crossline', 'extended', 'ray'])
const EXTENDS_RIGHT = new Set(['pitchfork', 'hray'])

/** true bila tidak ada bagian alat yang mungkin terlihat di area [0, width] (cadangan §1 tahap 1). */
export function offscreen(tool: string, P: Px[], width: number): boolean {
  if (P.length === 0 || FULL_WIDTH.has(tool)) return false
  if (P.every((q) => q.x > width)) return true
  return !EXTENDS_RIGHT.has(tool) && P.every((q) => q.x < 0)
}

const PERIOD_MS: Record<string, number> = {
  second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000, month: 2_592_000_000, year: 31_536_000_000,
}
export const periodMs = (p: Period | null | undefined) => (p ? (PERIOD_MS[p.type] ?? 0) * p.span : 0)

// jumlah gambar pada simbol aktif (diisi useDrawings) untuk menyederhanakan label saat padat
let drawingCount = 0
export const setDrawingCount = (n: number) => { drawingCount = n }

let registered = false
export function registerDrawingOverlays() {
  if (registered) return
  registered = true
  for (const t of TOOLS) {
    const draw = DRAW[t.id]
    if (!draw) continue
    registerOverlay<DrawExtend>({
      name: overlayName(t.id),
      totalStep: typeof t.points === 'number' ? t.points + 1 : FREE_STEPS,
      drawingMode: t.points === 'brush' ? 'continuous' : 'step',
      needDefaultPointFigure: t.points !== 'brush',
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: (p: OverlayCreateFiguresCallbackParams<DrawExtend>) => {
        const P = p.coordinates as Px[]
        if (offscreen(t.id, P, p.bounding.width)) return []
        const yAxis = p.yAxis
        const st = { ...DEFAULT_STYLE, ...(p.overlay.extendData?.style ?? {}) }
        const ctx: Ctx = {
          width: p.bounding.width, height: p.bounding.height,
          priceToY: (v) => (yAxis ? yAxis.convertToPixel(v) : 0),
          digits: p.overlay.extendData?.digits ?? 2,
          color: st.color, lineWidth: st.width, dashed: st.dashed, text: st.text,
          times: p.overlay.points.map((x) => x.timestamp ?? 0),
          periodMs: periodMs(p.chart.getPeriod()),
        }
        return thinLabels(t.id, draw(P, p.overlay.points.map((x) => x.value ?? 0), ctx), drawingCount)
      },
    })
  }
}
