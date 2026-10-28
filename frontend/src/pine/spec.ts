// IndicatorSpec sintetis untuk satu skrip Pine, supaya dialog memakai form skema 7B yang sama (Parameter + Gaya).
// Input dari pindaian source; plot (Gaya) baru dikenal setelah hitung pertama selesai.
import type { CustomIndicator } from '../api'
import type { BufferDef, BufferStyle, IndicatorInstance, IndicatorSpec } from '../indicators/mt5/types'
import type { PinePlot } from './host'
import { scanInputs } from './inputs'
import { scanOverlay } from './validate'

const hex6 = (c: string | null, fallback: string): string => (c && /^#[0-9a-fA-F]{6}/.test(c) ? c.slice(0, 7).toLowerCase() : fallback)
const DEFAULT_PLOT_COLOR = '#2962ff'

export const defaultBufferStyle = (p: PinePlot): { color: string; width: number; style: BufferStyle } => ({
  color: hex6(p.color, DEFAULT_PLOT_COLOR), width: 2,
  style: p.kind === 'histogram' || p.kind === 'columns' ? 'histogram' : p.kind === 'circles' ? 'dots' : 'line',
})

const STYLE_KINDS = new Set(['line', 'step', 'circles', 'histogram', 'columns'])

export function pineSpec(script: CustomIndicator, plots?: PinePlot[]): IndicatorSpec {
  const buffers: BufferDef[] = (plots ?? []).filter((p) => STYLE_KINDS.has(p.kind)).map((p) => {
    const d = defaultBufferStyle(p)
    return { key: p.key, label: p.title, color: d.color, width: d.width, style: d.style }
  })
  return {
    type: `pine:${script.id}`, label: script.name, group: 'trend', pane: scanOverlay(script.source) ? 'main' : 'sub',
    inputs: scanInputs(script.source).map((p) => p.def), buffers, compute: () => ({}),
  }
}

/** Instance dengan gaya per plot terisi bawaan untuk plot yang belum punya gaya tersimpan. */
export function withPlotStyles(inst: IndicatorInstance, spec: IndicatorSpec): IndicatorInstance {
  const buffers = { ...inst.style.buffers }
  for (const b of spec.buffers) buffers[b.key] ??= { color: b.color, width: b.width, style: b.style, visible: true }
  return { ...inst, style: { ...inst.style, buffers } }
}
