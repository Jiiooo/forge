// Mendaftarkan indikator MT5 ke KLineChart (satu template per tipe) dan menggambarnya sendiri:
// nilai yang digeser ke masa depan (Senkou, Alligator, shift > 0) tampil di kanan bar terakhir (Q6).
import { registerIndicator, type Chart, type Indicator, type IndicatorCreate } from 'klinecharts'
import { defaultStyle, normalizeInputs, SPECS, specOf } from './specs'
import type { BufferDef, IndicatorInstance, IndicatorSpec, Inputs, Series } from './types'

type Row = Record<string, number | null>
type Style = IndicatorInstance['style']

const FULL = new WeakMap<object, Record<string, Series>>()   // hasil penuh per instance (termasuk bar masa depan)
const CANDLE_PANE = 'candle_pane'
let registered = false

const labelOf = (spec: IndicatorSpec, inputs: Inputs): string =>
  spec.inputs.map((d) => String(inputs[d.key])).join(', ')

/** Jumlah bar di kanan bar terakhir yang dipakai nilai terdepan dari semua instance. */
export function maxHorizon(instances: IndicatorInstance[]): number {
  let h = 0
  for (const inst of instances) {
    const spec = specOf(inst.type)
    if (spec?.horizon && inst.visible) h = Math.max(h, spec.horizon(normalizeInputs(spec, inst.inputs)))
  }
  return h
}

function drawBuffer(ctx: CanvasRenderingContext2D, def: BufferDef, st: Style['buffers'][string], full: Record<string, Series>,
                    from: number, to: number, x: (i: number) => number, y: (v: number) => number, barW: number) {
  const s = full[def.key]
  if (!s || !st.visible || st.style === 'none') return
  ctx.save()
  ctx.setLineDash([])
  ctx.strokeStyle = st.color
  ctx.fillStyle = st.color
  ctx.lineWidth = st.width
  if (st.style === 'line') {
    ctx.beginPath()
    let open = false
    for (let i = from; i <= to && i < s.length; i++) {
      const v = s[i]
      if (v === null || v === undefined) { open = false; continue }
      if (open) ctx.lineTo(x(i), y(v)); else { ctx.moveTo(x(i), y(v)); open = true }
    }
    ctx.stroke()
  } else if (st.style === 'histogram') {
    const colors = def.colorFrom ? full[def.colorFrom] : undefined
    const y0 = y(0)
    const w = Math.max(1, Math.round(barW * 0.7))
    for (let i = from; i <= to && i < s.length; i++) {
      const v = s[i]
      if (v === null || v === undefined) continue
      if (colors && def.palette) ctx.fillStyle = def.palette[Math.min(def.palette.length - 1, Math.max(0, (colors[i] as number) | 0))]
      const yy = y(v)
      ctx.fillRect(Math.round(x(i) - w / 2), Math.min(yy, y0), w, Math.max(1, Math.abs(y0 - yy)))
    }
  } else {
    const r = Math.max(1.5, st.width + 0.5)
    for (let i = from; i <= to && i < s.length; i++) {
      const v = s[i]
      if (v === null || v === undefined) continue
      ctx.beginPath()
      if (st.style === 'arrow' && def.arrow) {
        // panah di luar bar: 'up' duduk di atas nilai (tip ke atas), 'down' di bawah nilai (tip ke bawah)
        const cx = x(i), cy = y(v), s = def.arrow === 'up' ? -1 : 1, base = s * r * 1.5, tip = s * r * 4.5
        ctx.moveTo(cx, cy + tip); ctx.lineTo(cx - r * 1.8, cy + base); ctx.lineTo(cx + r * 1.8, cy + base); ctx.closePath()
      }
      else if (st.style === 'arrow') { const cx = x(i), cy = y(v); ctx.moveTo(cx, cy - r * 2); ctx.lineTo(cx - r * 1.5, cy); ctx.lineTo(cx + r * 1.5, cy); ctx.closePath() }
      else ctx.arc(x(i), y(v), r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

export function registerMt5Indicators(): void {
  if (registered) return
  registered = true
  for (const spec of SPECS) {
    registerIndicator<Row, Inputs, { style?: Style }>({
      name: spec.type,
      shortName: spec.label,
      // skala harga (MA, Bands, MACD, ATR, ...) mengikuti digit simbol; oscillator/volume punya `precision` sendiri
      series: spec.precision === undefined ? 'price' : 'normal',
      ...(spec.precision === undefined ? {} : { precision: spec.precision }),
      calcParams: [],
      minValue: spec.yMin ?? null,
      figures: spec.buffers.filter((b) => b.style !== 'none').map((b) => ({ key: b.key, title: `${b.label}: `, type: 'line' })),
      calc: (dataList, indicator) => {
        const bars = dataList.map((d) => ({ o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume ?? 0 }))
        const full = spec.compute(bars, normalizeInputs(spec, (indicator.calcParams as unknown[])[0]))
        FULL.set(indicator, full)
        return bars.map((_, i) => {
          const row: Row = {}
          for (const b of spec.buffers) row[b.key] = full[b.key]?.[i] ?? null
          return row
        })
      },
      draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
        const full = FULL.get(indicator)
        if (!full) return true
        const ext = (indicator.extendData ?? {}) as { style?: Style }
        const style = ext.style ?? defaultStyle(spec)
        const range = chart.getVisibleRange()
        const bar = chart.getBarSpace()
        const x = (i: number) => xAxis.convertToPixel(i)
        const y = (v: number) => yAxis.convertToPixel(v)
        // sampai tepi kanan pane, termasuk bar masa depan di luar data
        const toRight = range.to + Math.ceil(bounding.width / Math.max(1, bar.bar))
        if (style.levels?.length) {
          ctx.save()
          ctx.strokeStyle = 'rgba(150,150,150,0.55)'
          ctx.lineWidth = 1
          ctx.setLineDash([4, 4])
          for (const lv of style.levels) { const yy = y(lv) + 0.5; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(bounding.width, yy); ctx.stroke() }
          ctx.restore()
        }
        for (const def of spec.buffers) {
          const st = style.buffers[def.key] ?? { color: def.color, width: def.width, style: def.style, visible: true }
          drawBuffer(ctx, def, st, full, Math.max(0, range.from - 1), toRight, x, y, bar.bar)
        }
        return true
      },
      createTooltipDataSource: ({ indicator, crosshair }) => {
        const full = FULL.get(indicator)
        const ext = (indicator.extendData ?? {}) as { style?: Style }
        const style = ext.style ?? defaultStyle(spec)
        const idx = crosshair.dataIndex ?? indicator.result.length - 1
        const legends = spec.buffers.filter((b) => b.style !== 'none' && style.buffers[b.key]?.visible !== false).map((b) => {
          const v = full?.[b.key]?.[idx]
          return {
            title: { text: `${b.label}: `, color: style.buffers[b.key]?.color ?? b.color },
            value: { text: v === null || v === undefined ? '—' : v.toFixed(indicator.precision), color: style.buffers[b.key]?.color ?? b.color },
          }
        })
        return { name: spec.label, calcParamsText: `(${labelOf(spec, normalizeInputs(spec, (indicator.calcParams as unknown[])[0]))})`, features: [], legends }
      },
    })
  }
}

// ---------- sinkronisasi instance prefs → chart ----------
export function indicatorCreate(inst: IndicatorInstance): IndicatorCreate<Row, Inputs, { style: Style }> | null {
  const spec = specOf(inst.type)
  if (!spec) return null
  return {
    name: spec.type, id: inst.id,
    calcParams: [normalizeInputs(spec, inst.inputs)],
    extendData: { style: inst.style },
    visible: inst.visible,
    ...(spec.pane === 'main' ? { paneId: CANDLE_PANE } : {}),
  } as unknown as IndicatorCreate<Row, Inputs, { style: Style }>
}

/** Samakan chart dengan daftar instance: hapus yang hilang, buat yang baru, perbarui yang berubah. */
export function syncMt5Indicators(chart: Chart, instances: IndicatorInstance[], applied: Map<string, string>): void {
  registerMt5Indicators()
  const want = new Map(instances.map((i) => [i.id, i]))
  for (const [id, sig] of [...applied]) {
    const inst = want.get(id)
    if (!inst || sig.split('|')[0] !== inst.type) { chart.removeIndicator({ id }); applied.delete(id) }
  }
  for (const inst of instances) {
    const create = indicatorCreate(inst)
    if (!create) continue
    const sig = `${inst.type}|${JSON.stringify(inst)}`
    if (applied.get(inst.id) === sig) continue
    if (applied.has(inst.id)) chart.overrideIndicator(create as IndicatorCreate)
    else chart.createIndicator(create as IndicatorCreate, true)
    applied.set(inst.id, sig)
  }
}

export type { Indicator }
