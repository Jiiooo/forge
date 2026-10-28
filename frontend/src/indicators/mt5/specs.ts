// Daftar spesifikasi indikator MT5 (batch 1) + nilai bawaan / validasi input dari skema.
import type { BufferStyle, IndicatorInstance, IndicatorSpec, InputDef, Inputs, InputValue } from './types'
import { MT5_BANDS, MT5_ICHIMOKU, MT5_MA } from './trend'
import { MT5_ATR, MT5_MACD, MT5_RSI, MT5_STOCH } from './oscillator'
import { MT5_VOLUMES } from './volume'
import { MT5_ALLIGATOR } from './billwilliams'

export const SPECS: IndicatorSpec[] = [
  MT5_MA, MT5_BANDS, MT5_ICHIMOKU,
  MT5_RSI, MT5_MACD, MT5_STOCH, MT5_ATR,
  MT5_VOLUMES,
  MT5_ALLIGATOR,
]
const BY_TYPE = new Map(SPECS.map((s) => [s.type, s]))
export const specOf = (type: string): IndicatorSpec | undefined => BY_TYPE.get(type)

export const GROUP_LABEL: Record<IndicatorSpec['group'], string> = {
  trend: 'Trend', oscillator: 'Oscillator', volume: 'Volume', billwilliams: 'Bill Williams',
}

/** Nilai valid untuk satu input; rusak/di luar batas → bawaan spec (int dibulatkan, enum tersembunyi tetap sah). */
export function coerceInput(def: InputDef, v: unknown): InputValue {
  switch (def.type) {
    case 'bool': return typeof v === 'boolean' ? v : (def.default as boolean)
    case 'enum': return typeof v === 'string' && def.options?.some((o) => o.value === v) ? v : def.default
    default: {
      if (typeof v !== 'number' || !Number.isFinite(v)) return def.default
      const x = def.type === 'int' ? Math.round(v) : v
      if (def.min !== undefined && x < def.min) return def.default
      if (def.max !== undefined && x > def.max) return def.default
      return x
    }
  }
}

export function normalizeInputs(spec: IndicatorSpec, raw: unknown): Inputs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Inputs = {}
  for (const d of spec.inputs) out[d.key] = coerceInput(d, r[d.key])
  return out
}

export function defaultInputs(spec: IndicatorSpec): Inputs {
  return Object.fromEntries(spec.inputs.map((d) => [d.key, d.default]))
}

export function defaultStyle(spec: IndicatorSpec): IndicatorInstance['style'] {
  return {
    buffers: Object.fromEntries(spec.buffers.map((b) => [b.key, { color: b.color, width: b.width, style: b.style, visible: true }])),
    ...(spec.levels ? { levels: [...spec.levels] } : {}),
  }
}

let seq = 0
export const newInstanceId = (): string => `i${Date.now().toString(36)}${(seq++).toString(36)}`

export function makeInstance(type: string, inputs?: Record<string, unknown>, id = newInstanceId()): IndicatorInstance | null {
  const spec = specOf(type)
  if (!spec) return null
  return { id, type, inputs: inputs ? normalizeInputs(spec, inputs) : defaultInputs(spec), style: defaultStyle(spec), visible: true }
}

const STYLES: BufferStyle[] = ['line', 'histogram', 'dots', 'arrow', 'none']
const HEX = /^#[0-9a-fA-F]{6}$/

/** Gaya per buffer: nilai rusak → bawaan spec; buffer yang tidak ada di spec dibuang. */
export function normalizeStyle(spec: IndicatorSpec, raw: unknown): IndicatorInstance['style'] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { buffers?: Record<string, Partial<Record<string, unknown>>>; levels?: unknown }
  const buffers: IndicatorInstance['style']['buffers'] = {}
  for (const b of spec.buffers) {
    const x = (r.buffers && typeof r.buffers === 'object' ? r.buffers[b.key] : undefined) ?? {}
    buffers[b.key] = {
      color: typeof x.color === 'string' && HEX.test(x.color) ? x.color : b.color,
      width: typeof x.width === 'number' && x.width >= 1 && x.width <= 5 ? Math.round(x.width) : b.width,
      style: STYLES.includes(x.style as BufferStyle) && (b.style === 'none') === (x.style === 'none') ? (x.style as BufferStyle) : b.style,
      visible: typeof x.visible === 'boolean' ? x.visible : true,
    }
  }
  const levels = spec.levels
    ? (Array.isArray(r.levels) ? r.levels.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 8) : [...spec.levels])
    : undefined
  return { buffers, ...(levels ? { levels } : {}) }
}

/** Satu entri instance (bentuk baru) dari prefs; tipe asing → null (pemanggil memutuskan: `pine:` dipertahankan). */
export function normalizeInstance(raw: unknown): IndicatorInstance | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || r.id.length > 64 || typeof r.type !== 'string') return null
  const spec = specOf(r.type)
  if (!spec) return null
  return { id: r.id, type: spec.type, inputs: normalizeInputs(spec, r.inputs), style: normalizeStyle(spec, r.style), visible: r.visible !== false }
}
