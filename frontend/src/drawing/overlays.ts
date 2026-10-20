// Alat gambar sebagai overlay KLineChart, didaftarkan dari katalog. Geometri murni ada di geometry/*.ts.
import { registerOverlay, type Chart, type OverlayCreateFiguresCallbackParams, type Period } from 'klinecharts'
import { TOOLS } from './catalog'
import { DEFAULT_COLOR, thinLabels, type Ctx, type Figure, type Px } from './geometry/common'
import { disjoint, flattop, parallel, regression } from './geometry/channels'
import { fibArcs, fibChannel, fibCircles, fibExtension, fibFan, fibRetracement, fibSpiral, fibTimeZone, fibWedge } from './geometry/fib'
import { avwap, barsPattern, forecast, ghostFeed, tickProfile, volProfile } from './geometry/forecast'
import { getProfile } from './tickProfile'
import { gannBox, gannFan, gannSquare } from './geometry/gann'
import { cyclic, icon, pattern, PATTERNS, sine, timeCycles } from './geometry/patterns'
import { crossline, extended, hline, hray, infoline, ray, trendangle, trendline, vline } from './geometry/lines'
import { daterange, dprange, pricerange } from './geometry/measure'
import { pitchfork } from './geometry/pitchforks'
import { longShort } from './geometry/projection'
import { arc, arrow, arrowMark, brush, circle, curve, dcurve, ellipse, highlighter, polygon, polyline, rect, rotrect, triangle } from './geometry/shapes'
import { anchoredtext, callout, comment, flag, note, pricelabel, pricenote, signpost, table, text } from './geometry/text'

export interface DrawStyle { color: string; width: number; dashed: boolean; text?: string }
export const DEFAULT_STYLE: DrawStyle = { color: DEFAULT_COLOR, width: 1, dashed: false }

export interface DrawExtend { style?: Partial<DrawStyle>; digits?: number; extra?: string }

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
  parallel: (P, _v, c) => parallel(P, c),
  regression: (P, _v, c) => regression(P, c),
  flattop: (P, _v, c) => flattop(P, c),
  disjoint: (P, _v, c) => disjoint(P, c),
  pitchfork: (P, _v, c) => pitchfork(P, c),
  schiff: (P, _v, c) => pitchfork(P, c, 'schiff'),
  mschiff: (P, _v, c) => pitchfork(P, c, 'mschiff'),
  insidefork: (P, _v, c) => pitchfork(P, c, 'insidefork'),
  fibret: (P, v, c) => fibRetracement(P, v, c),
  fibext: (P, v, c) => fibExtension(P, v, c),
  fibchannel: (P, _v, c) => fibChannel(P, c),
  fibtime: (P, _v, c) => fibTimeZone(P, c),
  fibfan: (P, _v, c) => fibFan(P, c),
  fibcircles: (P, _v, c) => fibCircles(P, c),
  fibspiral: (P, _v, c) => fibSpiral(P, c),
  fibarcs: (P, _v, c) => fibArcs(P, c),
  fibwedge: (P, _v, c) => fibWedge(P, c),
  gannbox: (P, _v, c) => gannBox(P, c),
  gannsquare: (P, _v, c) => gannSquare(P, c),
  gannfan: (P, _v, c) => gannFan(P, c),
  long: (P, v, c) => longShort('buy', P, v, c, c.extra),
  short: (P, v, c) => longShort('sell', P, v, c, c.extra),
  pricerange: (P, v, c) => pricerange(P, v, c),
  daterange: (P, _v, c) => daterange(P, c),
  dprange: (P, v, c) => dprange(P, v, c),
  path: (P, _v, c) => polyline(P, c),
  brush: (P, _v, c) => brush(P, c),
  text: (P, _v, c) => text(P, c),
  note: (P, _v, c) => note(P, c),
  pricelabel: (P, v, c) => pricelabel(P, v, c),
  cyclic: (P, _v, c) => cyclic(P, c),
  timecycles: (P, _v, c) => timeCycles(P, c),
  sine: (P, _v, c) => sine(P, c),
  icon: (P, _v, c) => icon(P, c),
  forecast: (P, v, c) => forecast(P, v, c),
  barspattern: (P, _v, c) => barsPattern(P, c),
  ghostfeed: (P, _v, c) => ghostFeed(P, c),
  avwap: (P, _v, c) => avwap(P, c),
  volprofile: (P, _v, c) => volProfile(P, c),
  tickprofile: (P, _v, c) => tickProfile(P, c),
  highlighter: (P, _v, c) => highlighter(P, c),
  arrow: (P, _v, c) => arrow(P, c),
  arrowup: (P, _v, c) => arrowMark(P, c, 'up'),
  arrowdown: (P, _v, c) => arrowMark(P, c, 'down'),
  rect: (P, _v, c) => rect(P, c),
  rotrect: (P, _v, c) => rotrect(P, c),
  circle: (P, _v, c) => circle(P, c),
  ellipse: (P, _v, c) => ellipse(P, c),
  polyline: (P, _v, c) => polygon(P, c),
  triangle: (P, _v, c) => triangle(P, c),
  arc: (P, _v, c) => arc(P, c),
  curve: (P, _v, c) => curve(P, c),
  dcurve: (P, _v, c) => dcurve(P, c),
  anchoredtext: (P, _v, c) => anchoredtext(P, c),
  pricenote: (P, v, c) => pricenote(P, v, c),
  callout: (P, _v, c) => callout(P, c),
  comment: (P, _v, c) => comment(P, c),
  signpost: (P, _v, c) => signpost(P, c),
  flag: (P, _v, c) => flag(P, c),
  table: (P, _v, c) => table(P, c),
  ...Object.fromEntries(Object.entries(PATTERNS).map(([id, spec]) => [id, ((P, v, c) => pattern(spec, P, v, c)) as Draw])),
}

// Alat selebar chart tidak pernah di-cull; alat yang memanjang ke kanan tidak di-cull dari kiri.
// Lingkaran/spiral bisa lebih besar dari titik-titiknya: tidak di-cull.
const FULL_WIDTH = new Set(['hline', 'crossline', 'extended', 'ray', 'fibtime', 'fibcircles', 'fibspiral', 'fibarcs', 'fibwedge',
                            'sine', 'headshoulders', 'trianglepat', 'circle', 'table'])
const EXTENDS_RIGHT = new Set(['pitchfork', 'schiff', 'mschiff', 'insidefork', 'hray', 'fibfan', 'gannfan', 'cyclic', 'timecycles', 'avwap', 'barspattern'])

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

/** Bar dengan waktu di [t0, t1] beserta x pikselnya (bars pattern, AVWAP, volume profile). */
function barsBetween(chart: Chart, t0: number, t1: number) {
  const bars = chart.getDataList().filter((b) => b.timestamp >= t0 && b.timestamp <= t1)
  if (!bars.length) return []
  const px = chart.convertToPixel(bars.map((b) => ({ timestamp: b.timestamp, value: b.close }))) as Partial<Px>[]
  return bars.map((b, i) => ({ t: b.timestamp, x: px[i]?.x ?? NaN, y: px[i]?.y ?? NaN, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume ?? 0 }))
    .filter((b) => Number.isFinite(b.x))
}

/** Titik close (piksel) bar dengan waktu di [t0, t1] (regression trend). */
function closesBetween(chart: Chart, t0: number, t1: number): Px[] {
  const bars = barsBetween(chart, t0, t1)
  return bars.length < 2 ? [] : bars.map((b) => ({ x: b.x, y: b.y }))
}
const DATA_TOOLS = new Set(['barspattern', 'avwap', 'volprofile'])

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
          series: t.id === 'regression' ? (t0, t1) => closesBetween(p.chart, t0, t1) : undefined,
          bars: DATA_TOOLS.has(t.id) ? (t0, t1) => barsBetween(p.chart, t0, t1) : undefined,
          profile: t.id === 'tickprofile' && p.overlay.points.length >= 2 && p.overlay.points.every((x) => x.timestamp)
            ? getProfile(p.overlay.points[0].timestamp!, p.overlay.points[1].timestamp!, () => { p.chart.overrideOverlay({ id: p.overlay.id }) })
            : undefined,
          barSpace: p.chart.getBarSpace().bar,
          extra: p.overlay.extendData?.extra,
        }
        return thinLabels(t.id, draw(P, p.overlay.points.map((x) => x.value ?? 0), ctx), drawingCount)
      },
    })
  }
}
