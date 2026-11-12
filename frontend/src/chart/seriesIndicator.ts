// Indikator seri kustom `td_series` (T12a): menggambar tipe chart non-bawaan di pane candle.
// Candle dijadikan area transparan supaya skala Y dan crosshair tetap dari data asli (sumbu waktu = bar MT5).
import { registerIndicator, type Chart, type IndicatorCreate } from 'klinecharts'
import type { ChartTypeDef, SeriesMode } from './chartTypes'
import type { ChartSettings } from './chartSettings'

export const SERIES_ID = 'td_series'
const CANDLE_PANE = 'candle_pane'
const ACCENT = '#2962ff'
const UP = '#089981'
const DOWN = '#f23645'

export interface SeriesColors { up: string; down: string; line: string }
export interface SeriesBar { open: number; high: number; low: number; close: number; volume?: number }
export interface DrawArgs {
  ctx: CanvasRenderingContext2D
  mode: SeriesMode
  data: readonly SeriesBar[]
  from: number
  to: number
  x: (i: number) => number
  y: (v: number) => number
  barW: number
  height: number
  colors: SeriesColors
  baseline?: number
}

const alpha = (hex: string, a: number) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

function path(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath()
  pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)))
}

/** Gambar satu seri. Murni terhadap ctx, jadi bisa dites dengan ctx tiruan. */
export function drawSeries(a: DrawArgs): void {
  const { ctx, mode, data, x, y, barW, colors } = a
  const from = Math.max(0, a.from), to = Math.min(data.length - 1, a.to)
  if (to < from) return
  ctx.save()
  ctx.setLineDash([])
  ctx.lineWidth = 1.5
  ctx.lineJoin = 'round'
  const idx: number[] = []
  for (let i = from; i <= to; i++) idx.push(i)
  const closeLine = () => idx.map((i): [number, number] => [x(i), y(data[i].close)])
  switch (mode) {
    case 'line': case 'markers': {
      ctx.strokeStyle = colors.line
      path(ctx, closeLine()); ctx.stroke()
      if (mode === 'markers') {
        ctx.fillStyle = colors.line
        for (const i of idx) { ctx.beginPath(); ctx.arc(x(i), y(data[i].close), 2.5, 0, Math.PI * 2); ctx.fill() }
      }
      break
    }
    case 'step': {
      const pts: [number, number][] = []
      idx.forEach((i, k) => {
        if (k) pts.push([x(i), y(data[idx[k - 1]].close)])
        pts.push([x(i), y(data[i].close)])
      })
      ctx.strokeStyle = colors.line
      path(ctx, pts); ctx.stroke()
      break
    }
    case 'hlc': {
      const H = idx.map((i): [number, number] => [x(i), y(data[i].high)])
      const L = idx.map((i): [number, number] => [x(i), y(data[i].low)])
      const C = closeLine()
      const fill = (A: [number, number][], B: [number, number][], color: string) => {
        path(ctx, [...A, ...[...B].reverse()]); ctx.closePath(); ctx.fillStyle = alpha(color, 0.25); ctx.fill()
      }
      fill(H, C, colors.up); fill(C, L, colors.down)
      ctx.strokeStyle = colors.up; path(ctx, H); ctx.stroke()
      ctx.strokeStyle = colors.down; path(ctx, L); ctx.stroke()
      ctx.strokeStyle = colors.line; path(ctx, C); ctx.stroke()
      break
    }
    case 'baseline': {
      const base = a.baseline ?? data[from].close
      const yb = y(base)
      const C = closeLine()
      const region = (top: boolean, color: string) => {
        ctx.save()
        ctx.beginPath(); ctx.rect(0, top ? 0 : yb, 1e5, top ? yb : 1e5); ctx.clip()
        path(ctx, [[C[0][0], yb], ...C, [C[C.length - 1][0], yb]]); ctx.closePath()
        ctx.fillStyle = alpha(color, 0.22); ctx.fill()
        ctx.strokeStyle = color; path(ctx, C); ctx.stroke()
        ctx.restore()
      }
      region(true, colors.up); region(false, colors.down)
      ctx.strokeStyle = 'rgba(150,150,150,0.6)'; ctx.setLineDash([4, 4])
      ctx.beginPath(); ctx.moveTo(0, yb); ctx.lineTo(x(to) + barW, yb); ctx.stroke()
      break
    }
    case 'columns': {
      const w = Math.max(1, Math.round(barW * 0.7))
      for (const i of idx) {
        const prev = i > 0 ? data[i - 1].close : data[i].open
        ctx.fillStyle = data[i].close >= prev ? colors.up : colors.down
        const yy = y(data[i].close)
        ctx.fillRect(Math.round(x(i) - w / 2), yy, w, Math.max(1, a.height - yy))
      }
      break
    }
    case 'highlow': {
      const w = Math.max(1, Math.round(barW * 0.5))
      ctx.fillStyle = colors.line
      for (const i of idx) {
        const yh = y(data[i].high), yl = y(data[i].low)
        ctx.fillRect(Math.round(x(i) - w / 2), yh, w, Math.max(1, yl - yh))
      }
      break
    }
    case 'volcandle': {
      let vmax = 0
      for (const i of idx) vmax = Math.max(vmax, data[i].volume ?? 0)
      for (const i of idx) {
        const b = data[i]
        const col = b.close >= b.open ? colors.up : colors.down
        const w = Math.max(1, Math.round(barW * (vmax > 0 ? 0.15 + 0.85 * ((b.volume ?? 0) / vmax) : 0.6)))
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(Math.round(x(i)) + 0.5, y(b.high)); ctx.lineTo(Math.round(x(i)) + 0.5, y(b.low)); ctx.stroke()
        const yo = y(b.open), yc = y(b.close)
        ctx.fillRect(Math.round(x(i) - w / 2), Math.min(yo, yc), w, Math.max(1, Math.abs(yo - yc)))
      }
      break
    }
  }
  ctx.restore()
}

export interface SeriesExtend { mode: SeriesMode; colors: SeriesColors; baseline?: number }
let registered = false
export function registerSeriesIndicator(): void {
  if (registered) return
  registered = true
  registerIndicator<Record<string, never>, unknown, SeriesExtend>({
    name: SERIES_ID,
    shortName: '',
    series: 'price',
    calcParams: [],
    figures: [],
    calc: (dataList) => dataList.map(() => ({})),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const ext = indicator.extendData as SeriesExtend | undefined
      if (!ext) return true
      const range = chart.getVisibleRange()
      drawSeries({
        ctx, mode: ext.mode, data: chart.getDataList(), from: range.from - 1, to: range.to + 1,
        x: (i) => xAxis.convertToPixel(i), y: (v) => yAxis.convertToPixel(v),
        barW: chart.getBarSpace().bar, height: bounding.height, colors: ext.colors, baseline: ext.baseline,
      })
      return true
    },
    createTooltipDataSource: () => ({ name: '', calcParamsText: '', features: [], legends: [] }),
  })
}

/** Gaya candle untuk tipe: seri = area transparan, line/area = area berwarna, lainnya = tipe bawaan. */
export function candleStylesFor(def: ChartTypeDef): Record<string, unknown> {
  const area = (extra: Record<string, unknown>) => ({ candle: { type: 'area', area: { smooth: false, point: { show: false }, ...extra } } })
  if (def.render === 'series') return area({ lineSize: 0, lineColor: 'rgba(0,0,0,0)', backgroundColor: 'rgba(0,0,0,0)' })
  if (def.id === 'line') return area({ lineSize: 2, lineColor: ACCENT, backgroundColor: 'rgba(0,0,0,0)' })
  if (def.id === 'area') return area({ lineSize: 2, lineColor: ACCENT, backgroundColor: [{ offset: 0, color: alpha(ACCENT, 0.3) }, { offset: 1, color: alpha(ACCENT, 0.02) }] })
  return { candle: { type: def.native ?? 'candle_solid' } }
}

/** Pasang/lepas indikator seri dan gaya candle sesuai tipe. Dipanggil tiap tipe/tema/pengaturan berubah. */
export function syncSeries(chart: Chart, def: ChartTypeDef, _theme: 'dark' | 'light', settings?: ChartSettings): void {
  chart.setStyles(candleStylesFor(def) as never)
  const exists = chart.getIndicators({ id: SERIES_ID }).length > 0
  if (def.render !== 'series' || !def.mode) {
    if (exists) chart.removeIndicator({ id: SERIES_ID })
    return
  }
  registerSeriesIndicator()
  const body = settings?.body?.on === false ? undefined : settings?.body
  const create = {
    name: SERIES_ID, id: SERIES_ID, paneId: CANDLE_PANE, calcParams: [], visible: true,
    extendData: { mode: def.mode, colors: { up: body?.up ?? UP, down: body?.down ?? DOWN, line: ACCENT } } satisfies SeriesExtend,
  } as unknown as IndicatorCreate
  if (exists) chart.overrideIndicator(create)
  else chart.createIndicator(create, true)
}
