// Spike 3a: alat gambar sebagai overlay KLineChart. Geometri murni ada di geometry/*.ts.
import { registerOverlay, type Chart, type OverlayCreateFiguresCallbackParams } from 'klinecharts'
import { DEFAULT_COLOR, type Ctx, type Figure, type Px } from './geometry/common'
import { fibRetracement } from './geometry/fib'
import { pitchfork } from './geometry/pitchforks'
import { longShort } from './geometry/projection'
import { brush, polyline } from './geometry/shapes'

export interface DrawExtend { color?: string; digits?: number }

export interface ToolDef {
  id: string
  name: string
  points: number | 'free' | 'brush'   // jumlah titik, bebas (selesai dobel-klik), atau goresan
}

/** Alat spike. Katalog lengkap (±80 alat) masuk di batch 3b–3e. */
export const SPIKE_TOOLS: ToolDef[] = [
  { id: 'pitchfork', name: 'Pitchfork', points: 3 },
  { id: 'fibret', name: 'Fib retracement', points: 2 },
  { id: 'long', name: 'Long position', points: 3 },
  { id: 'short', name: 'Short position', points: 3 },
  { id: 'path', name: 'Path', points: 'free' },
  { id: 'brush', name: 'Brush', points: 'brush' },
]

export const overlayName = (tool: string) => `td_${tool}`
const FREE_STEPS = 201   // KLineChart butuh totalStep tetap; path selesai lewat dobel-klik/forceComplete (maks 200 titik)

type Draw = (P: Px[], values: number[], ctx: Ctx) => Figure[]
const DRAW: Record<string, Draw> = {
  pitchfork: (P, _v, c) => pitchfork(P, c),
  fibret: (P, v, c) => fibRetracement(P, v, c),
  long: (P, v, c) => longShort('buy', P, v, c),
  short: (P, v, c) => longShort('sell', P, v, c),
  path: (P, _v, c) => polyline(P, c),
  brush: (P, _v, c) => brush(P, c),
}

// Alat yang menggambar sampai tepi kanan (median/tine pitchfork) tetap terlihat walau semua titiknya di kiri layar.
const EXTENDS_RIGHT = new Set(['pitchfork'])

/** true bila tidak ada bagian alat yang mungkin terlihat di area [0, width]. */
export function offscreen(tool: string, P: Px[], width: number): boolean {
  if (P.length === 0) return false
  if (P.every((q) => q.x > width)) return true
  return !EXTENDS_RIGHT.has(tool) && P.every((q) => q.x < 0)
}

let registered = false
export function registerDrawingOverlays() {
  if (registered) return
  registered = true
  for (const t of SPIKE_TOOLS) {
    registerOverlay<DrawExtend>({
      name: overlayName(t.id),
      totalStep: typeof t.points === 'number' ? t.points + 1 : FREE_STEPS,
      drawingMode: t.points === 'brush' ? 'continuous' : 'step',
      needDefaultPointFigure: t.points !== 'brush',   // handle titik untuk edit (kriteria spike)
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: (p: OverlayCreateFiguresCallbackParams<DrawExtend>) => {
        const yAxis = p.yAxis
        const ctx: Ctx = {
          width: p.bounding.width, height: p.bounding.height,
          priceToY: (v) => (yAxis ? yAxis.convertToPixel(v) : 0),
          digits: p.overlay.extendData?.digits ?? 2,
          color: p.overlay.extendData?.color ?? DEFAULT_COLOR,
        }
        const P = p.coordinates as Px[]
        if (offscreen(t.id, P, p.bounding.width)) return []  // cadangan §1 tahap 1: lewati objek di luar layar
        const values = p.overlay.points.map((x) => x.value ?? 0)
        return DRAW[t.id](P, values, ctx)
      },
    })
  }
}

/** Mulai menggambar alat di chart (klik titik-titik di chart). */
export function startDrawing(chart: Chart, tool: string, digits: number) {
  registerDrawingOverlays()
  chart.createOverlay({ name: overlayName(tool), groupId: 'td-draw', extendData: { digits } })
}

// Chart yang sedang tampil (diisi LiveChart), agar toolbar bisa memulai gambar tanpa prop drilling.
// Spike saja: di batch 3b diganti store gambar (useDrawings).
let active: { chart: Chart; digits: number } | null = null
export function setActiveChart(chart: Chart | null, digits = 2) { active = chart ? { chart, digits } : null }
export function drawOnActive(tool: string): boolean {
  if (!active) return false
  startDrawing(active.chart, tool, active.digits)
  return true
}
