// Menggambar hasil Pine di KLineChart: satu template `PINE`, hasil per instance disimpan di scheduler.
// calc KLineChart boleh async: hitung berjalan di sandbox, chart tidak menunggu dan tergambar ulang saat hasil tiba,
// tanpa membuat ulang instance. Gaya per plot (warna/tebal/gaya/tampil) dari prefs instance.
import { registerIndicator, type Chart, type IndicatorCreate, type KLineData } from 'klinecharts'
import type { IndicatorInstance } from '../indicators/mt5/types'
import { sharedPineHost } from './bundle'
import type { PineBar, PinePlot, PineResult } from './host'
import { overrides, scanInputs } from './inputs'
import { PineScheduler, type Runner, type Snapshot } from './scheduler'
import { scanOverlay } from './validate'
import { scriptIdOf, scriptsStore } from './scripts'
import type { CustomIndicator } from '../api'
import { normalizeInputs } from '../indicators/mt5/specs'
import { defaultBufferStyle, pineSpec } from './spec'

type Style = IndicatorInstance['style']
type Row = Record<string, number | null>
interface Params { id: string; src: string; name: string; overrides: Record<string, number | string | boolean>; sig: string }

const CANDLE_PANE = 'candle_pane'
export const PINE_NAME = 'PINE'
const LINE_KINDS = new Set(['line', 'step', 'circles', 'histogram', 'columns'])

let scheduler: PineScheduler | null = null
export const pineScheduler = (runner?: Runner): PineScheduler => (scheduler ??= new PineScheduler(runner ?? sharedPineHost()))
/** hanya untuk tes: ganti pelari/jadwal */
export const _setScheduler = (s: PineScheduler | null): void => { scheduler = s }

const SNAP = new Map<string, Snapshot>()   // id instance → hasil terakhir yang diserahkan ke calc
const listeners = new Set<() => void>()
export const subscribePine = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const pineSnapshot = (id: string): Snapshot | undefined => SNAP.get(id)

const bufStyle = (style: Style | undefined, p: PinePlot) => {
  const d = defaultBufferStyle(p)
  const s = style?.buffers?.[p.key]
  return { ...d, ...(s ?? {}), visible: s?.visible !== false, custom: !!s && s.color !== d.color }
}

/** Indeks bar di dataList tempat hasil dimulai (waktu bar pertama hasil). */
function offsetOf(times: number[], data: KLineData[]): number {
  if (!times.length || !data.length) return -1
  let lo = 0, hi = data.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const t = data[mid].timestamp
    if (t === times[0]) return mid
    if (t < times[0]) lo = mid + 1; else hi = mid - 1
  }
  return -1
}

const fmt = (v: number | null | undefined, digits: number): string => (v === null || v === undefined ? '—' : v.toFixed(Math.min(8, digits)))

const rgba = (c: string | null | undefined, fallback: string): string => c ?? fallback

function draw(ctx: CanvasRenderingContext2D, chart: Chart, snap: Snapshot, style: Style | undefined,
              bounding: { width: number; height: number }, xAxis: { convertToPixel: (i: number) => number }, yAxis: { convertToPixel: (v: number) => number }): void {
  const result = snap.result
  if (!result) {
    if (snap.error) { ctx.save(); ctx.fillStyle = '#f23645'; ctx.font = '12px sans-serif'; ctx.fillText(`Pine: ${snap.error}`.slice(0, 120), 8, 16); ctx.restore() }
    return
  }
  const data = chart.getDataList()
  const off = offsetOf(snap.times, data)
  if (off < 0) return
  const range = chart.getVisibleRange()
  const barW = chart.getBarSpace().bar
  const from = Math.max(off, range.from - 1), to = Math.min(off + snap.times.length - 1, range.to + 1)
  const x = (j: number) => xAxis.convertToPixel(off + j)
  const y = (v: number) => yAxis.convertToPixel(v)
  const byKey = new Map(result.plots.map((p) => [p.key, p]))
  const j0 = from - off, j1 = to - off

  ctx.save()
  // 1) bgcolor: pita latar per bar
  for (const p of result.plots) {
    if (p.kind !== 'background' || !p.values) continue
    if (bufStyle(style, p).visible === false) continue
    for (let j = j0; j <= j1; j++) {
      if (!p.values[j]) continue
      const c = p.colors?.[j] ?? p.color
      if (!c) continue
      ctx.fillStyle = c
      ctx.fillRect(x(j) - barW / 2, 0, barW, bounding.height)
    }
  }
  // 2) fill antar dua plot / hline
  for (const p of result.plots) {
    if (p.kind !== 'fill') continue
    const a = byKey.get(p.plot1 ?? ''), b = byKey.get(p.plot2 ?? '')
    if (!a || !b) continue
    const av = (j: number) => (a.kind === 'hline' ? a.level ?? null : a.values?.[j] ?? null)
    const bv = (j: number) => (b.kind === 'hline' ? b.level ?? null : b.values?.[j] ?? null)
    let j = j0
    while (j <= j1) {
      if (av(j) === null || bv(j) === null) { j++; continue }
      const col = p.colors?.[j] ?? p.color ?? '#2962ff26'
      let e = j
      while (e + 1 <= j1 && av(e + 1) !== null && bv(e + 1) !== null && (p.colors?.[e + 1] ?? p.color ?? '#2962ff26') === col) e++
      ctx.beginPath()
      for (let k = j; k <= e; k++) { const px = x(k), py = y(av(k) as number); if (k === j) ctx.moveTo(px, py); else ctx.lineTo(px, py) }
      for (let k = e; k >= j; k--) ctx.lineTo(x(k), y(bv(k) as number))
      ctx.closePath()
      ctx.fillStyle = col
      ctx.fill()
      j = e + 1
    }
  }
  // 3) hline
  ctx.setLineDash([4, 4])
  ctx.lineWidth = 1
  for (const p of result.plots) {
    if (p.kind !== 'hline' || p.level === null || p.level === undefined) continue
    ctx.strokeStyle = rgba(p.color, 'rgba(150,150,150,0.6)')
    const yy = y(p.level) + 0.5
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(bounding.width, yy); ctx.stroke()
  }
  ctx.setLineDash([])
  // 4) plot garis/step/titik/histogram
  for (const p of result.plots) {
    if (!LINE_KINDS.has(p.kind) || !p.values) continue
    const st = bufStyle(style, p)
    if (!st.visible) continue
    const col = (j: number) => (!st.custom && p.colors?.[j]) || st.color
    ctx.strokeStyle = st.color; ctx.fillStyle = st.color; ctx.lineWidth = st.width
    if (st.style === 'line') {
      const step = p.kind === 'step'
      let prevJ = -1
      for (let j = j0; j <= j1; j++) {
        const v = p.values[j]
        if (v === null) { prevJ = -1; continue }
        if (prevJ >= 0) {
          const pv = p.values[prevJ] as number
          ctx.strokeStyle = col(j)
          ctx.beginPath()
          ctx.moveTo(x(prevJ), y(pv))
          if (step) ctx.lineTo(x(j), y(pv))
          ctx.lineTo(x(j), y(v))
          ctx.stroke()
        }
        prevJ = j
      }
    } else if (st.style === 'histogram') {
      const y0 = y(0), w = Math.max(1, Math.round(barW * 0.7))
      for (let j = j0; j <= j1; j++) {
        const v = p.values[j]
        if (v === null) continue
        ctx.fillStyle = col(j)
        const yy = y(v)
        ctx.fillRect(Math.round(x(j) - w / 2), Math.min(yy, y0), w, Math.max(1, Math.abs(y0 - yy)))
      }
    } else {
      const r = Math.max(1.5, st.width + 0.5)
      for (let j = j0; j <= j1; j++) {
        const v = p.values[j]
        if (v === null) continue
        ctx.fillStyle = col(j)
        ctx.beginPath(); ctx.arc(x(j), y(v), r, 0, Math.PI * 2); ctx.fill()
      }
    }
  }
  // 5) plotshape / plotchar
  for (const p of result.plots) {
    if ((p.kind !== 'shape' && p.kind !== 'char') || !p.values) continue
    if (bufStyle(style, p).visible === false) continue
    for (let j = j0; j <= j1; j++) {
      if (!p.values[j]) continue
      const bar = data[off + j]
      if (!bar) continue
      const c = p.colors?.[j] ?? p.color ?? '#2962ff'
      const loc = (p.location ?? '').toLowerCase()
      const above = loc === 'abovebar' || loc === 'top'
      const cx = x(j)
      const base = loc === 'top' ? 12 : loc === 'bottom' ? bounding.height - 12 : above ? y(bar.high) - 8 : y(bar.low) + 8
      drawGlyph(ctx, p, cx, base, above, c)
    }
  }
  ctx.restore()
}

function drawGlyph(ctx: CanvasRenderingContext2D, p: PinePlot, cx: number, cy: number, above: boolean, color: string): void {
  ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 1.5
  const s = 5
  if (p.kind === 'char') { ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.char ?? '', cx, cy); return }
  const name = (p.shape ?? '').replace('shape_', '')
  const dir = name.includes('down') || (!name.includes('up') && !above) ? 1 : -1   // 1 = ujung ke bawah
  ctx.beginPath()
  if (name.includes('label')) {
    const tw = Math.max(10, (p.text ?? '').length * 7 + 6)
    const ly = above ? cy - 8 : cy + 8
    ctx.fillRect(cx - tw / 2, ly - 8, tw, 16)
    ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(p.text ?? '', cx, ly)
    return
  }
  if (name.includes('triangle') || name.includes('arrow')) {
    ctx.moveTo(cx, cy + dir * s); ctx.lineTo(cx - s, cy - dir * s); ctx.lineTo(cx + s, cy - dir * s); ctx.closePath(); ctx.fill()
  } else if (name.includes('square')) ctx.fillRect(cx - s, cy - s, s * 2, s * 2)
  else if (name.includes('diamond')) { ctx.moveTo(cx, cy - s); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s); ctx.lineTo(cx - s, cy); ctx.closePath(); ctx.fill() }
  else if (name.includes('cross') || name.includes('xcross')) {
    ctx.moveTo(cx - s, cy - s); ctx.lineTo(cx + s, cy + s); ctx.moveTo(cx + s, cy - s); ctx.lineTo(cx - s, cy + s); ctx.stroke()
  } else { ctx.arc(cx, cy, s, 0, Math.PI * 2); ctx.fill() }
  if (p.text) { ctx.fillStyle = color; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.text, cx, cy + (above ? -14 : 14)) }
}

/** Kolom nilai per plot garis (untuk rentang sumbu Y dan tooltip) + level hline. */
export function rowsFor(result: PineResult, times: number[], data: KLineData[]): Row[] {
  const off = offsetOf(times, data)
  const rows: Row[] = data.map(() => ({}))
  if (off < 0) return rows
  const lines = result.plots.filter((p) => LINE_KINDS.has(p.kind) && p.values)
  for (let j = 0; j < times.length; j++) {
    const row = rows[off + j]
    if (!row) break
    for (const p of lines) row[p.key] = (p.values as (number | null)[])[j]
  }
  const last = rows[rows.length - 1]
  if (last) result.plots.forEach((p, i) => { if (p.kind === 'hline' && typeof p.level === 'number') last[`__hl${i}`] = p.level })
  return rows
}

let registered = false
export function registerPineIndicator(): void {
  if (registered) return
  registered = true
  registerIndicator<Row, Params, { style?: Style }>({
    name: PINE_NAME,
    shortName: 'Pine',
    series: 'price',
    calcParams: [],
    figures: [],
    calc: async (dataList, indicator) => {
      const prm = (indicator.calcParams as unknown[])[0] as Params | undefined
      if (!prm) return dataList.map(() => ({}))
      const bars: PineBar[] = dataList.map((d) => ({ openTime: d.timestamp, open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume ?? 0 }))
      const snap = await pineScheduler().request(prm.id, { src: prm.src, inputs: prm.overrides, sig: prm.sig }, bars)
      SNAP.set(prm.id, snap)
      listeners.forEach((l) => l())
      const rows = snap.result ? rowsFor(snap.result, snap.times, dataList) : dataList.map(() => ({}))
      if (snap.result) {
        ;(indicator as unknown as { figures: unknown[] }).figures = [
          ...snap.result.plots.filter((p) => LINE_KINDS.has(p.kind) && p.values).map((p) => ({ key: p.key, title: `${p.title}: `, type: 'line' })),
          ...snap.result.plots.flatMap((p, i) => (p.kind === 'hline' && typeof p.level === 'number' ? [{ key: `__hl${i}`, title: '', type: 'line' }] : [])),
        ]
      }
      return rows
    },
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const prm = (indicator.calcParams as unknown[])[0] as Params | undefined
      const snap = prm ? SNAP.get(prm.id) : undefined
      if (!snap) return true
      const style = ((indicator.extendData ?? {}) as { style?: Style }).style
      draw(ctx, chart, snap, style, bounding, xAxis, yAxis)
      return true
    },
    createTooltipDataSource: ({ indicator, crosshair, chart }) => {
      const prm = (indicator.calcParams as unknown[])[0] as Params | undefined
      const snap = prm ? SNAP.get(prm.id) : undefined
      const style = ((indicator.extendData ?? {}) as { style?: Style }).style
      const legends: { title: { text: string; color: string }; value: { text: string; color: string } }[] = []
      if (snap?.result) {
        const data = chart.getDataList()
        const off = offsetOf(snap.times, data)
        const idx = (crosshair.dataIndex ?? data.length - 1) - off
        for (const p of snap.result.plots) {
          if (!LINE_KINDS.has(p.kind) || !p.values) continue
          const st = bufStyle(style, p)
          if (!st.visible) continue
          legends.push({ title: { text: `${p.title}: `, color: st.color }, value: { text: off < 0 ? '—' : fmt(p.values[idx], indicator.precision), color: st.color } })
        }
      } else if (snap?.error) legends.push({ title: { text: 'Galat: ', color: '#f23645' }, value: { text: snap.error.slice(0, 60), color: '#f23645' } })
      return { name: prm?.name ?? 'Pine', calcParamsText: '', features: [], legends }
    },
  })
}

// ---------- sinkronisasi instance prefs → chart ----------
const paramsOf = (inst: IndicatorInstance, script: CustomIndicator, ctxKey: string): Params => {
  const inputs = scanInputs(script.source)
  const spec = pineSpec(script)
  const values = normalizeInputs(spec, inst.inputs)
  const ov = overrides(inputs, values)
  return { id: inst.id, src: script.source, name: script.name, overrides: ov, sig: `${script.id}@${script.version}|${ctxKey}|${JSON.stringify(ov)}` }
}

export function pineCreate(inst: IndicatorInstance, script: CustomIndicator, ctxKey: string): IndicatorCreate | null {
  const overlay = scanOverlay(script.source)
  return {
    name: PINE_NAME, id: inst.id,
    shortName: script.name,
    calcParams: [paramsOf(inst, script, ctxKey)],
    extendData: { style: inst.style },
    visible: inst.visible,
    ...(overlay ? { paneId: CANDLE_PANE } : { precision: 4 }),
  } as unknown as IndicatorCreate
}

/** Samakan instance `pine:` dengan chart. Memakai peta `applied` yang sama dengan indikator MT5 (id berbeda). */
export function syncPineIndicators(chart: Chart, instances: IndicatorInstance[], applied: Map<string, string>): void {
  registerPineIndicator()
  const ctxKey = `${chart.getSymbol()?.ticker ?? ''}|${JSON.stringify(chart.getPeriod() ?? {})}`
  const pine = instances.filter((i) => scriptIdOf(i.type) !== null)
  const want = new Set<string>()
  for (const inst of pine) {
    const script = scriptsStore.get(scriptIdOf(inst.type) as string)
    if (!script) continue   // belum termuat atau sudah dihapus: instance tetap di prefs, dialog menampilkan "skrip tidak ditemukan"
    want.add(inst.id)
    const create = pineCreate(inst, script, ctxKey)
    if (!create) continue
    const sig = `${inst.type}|${JSON.stringify(inst)}|${script.version}|${ctxKey}`
    if (applied.get(inst.id) === sig) continue
    if (applied.has(inst.id)) chart.overrideIndicator(create)
    else chart.createIndicator(create, true)
    applied.set(inst.id, sig)
  }
  // skrip hilang (dihapus) tetapi instance masih tergambar → buang dari chart
  for (const inst of pine) {
    if (!want.has(inst.id) && applied.has(inst.id)) { chart.removeIndicator({ id: inst.id }); applied.delete(inst.id); SNAP.delete(inst.id); pineScheduler().dispose(inst.id) }
  }
  // instance dihapus dari prefs: syncMt5Indicators sudah memanggil removeIndicator; bersihkan hasilnya
  const ids = new Set(instances.map((i) => i.id))
  for (const id of [...SNAP.keys()]) if (!ids.has(id)) { SNAP.delete(id); pineScheduler().dispose(id) }
}
