// Logika murni form bot indicator_rules (T8C-1): draft <-> kondisi backend, ringkasan teks.
import { ABSOLUTE_MSG, colorBuffers, otherOptions, valueBuffers, ABSOLUTE_LEVEL } from '../alerts/Mt5AlertForm'
import { colorName, mt5BufferText, mt5Name } from '../alerts/alertLines'
import { defaultInputs, normalizeInputs, specOf } from '../indicators/mt5/specs'
import type { IndicatorInstance, Inputs } from '../indicators/mt5/types'

export type RuleOp = 'cross_value' | 'cross_buffer' | 'color_change' | 'direction_change'
  | 'above_value' | 'below_value' | 'above_buffer' | 'below_buffer' | 'color_is'
export const RULE_OPS: RuleOp[] = ['cross_value', 'cross_buffer', 'color_change', 'direction_change', 'above_value', 'below_value', 'above_buffer', 'below_buffer', 'color_is']
export const RULE_OP_LABEL: Record<RuleOp, string> = {
  cross_value: 'Melewati nilai (kejadian)', cross_buffer: 'Memotong garis lain (kejadian)', color_change: 'Berubah warna (kejadian)',
  direction_change: 'Berubah arah (kejadian)', above_value: 'Di atas nilai (keadaan)', below_value: 'Di bawah nilai (keadaan)',
  above_buffer: 'Di atas garis lain (keadaan)', below_buffer: 'Di bawah garis lain (keadaan)', color_is: 'Berwarna (keadaan)',
}
export const MAX_CONDS = 2
const VALUE_OPS: RuleOp[] = ['cross_value', 'above_value', 'below_value']
const BUFFER_OPS: RuleOp[] = ['cross_buffer', 'above_buffer', 'below_buffer']
const COLOR_OPS: RuleOp[] = ['color_change', 'color_is']
const DIR_OPS: RuleOp[] = ['cross_value', 'cross_buffer', 'direction_change']
export const needsDir = (op: RuleOp) => DIR_OPS.includes(op)
export const isValueOp = (op: RuleOp) => VALUE_OPS.includes(op)
export const isBufferOp = (op: RuleOp) => BUFFER_OPS.includes(op)
export const isColorOp = (op: RuleOp) => COLOR_OPS.includes(op)

export interface CondDraft {
  type: string; inputs: Inputs; buffer: string; op: RuleOp; dir: 'up' | 'down'
  value: string; otherKey: string; color: number
  /** indikator pembanding dari bot tersimpan (bukan dari chart) */
  ext: IndicatorInstance[]
}

export function newDraft(type = 'MT5_RSI'): CondDraft {
  const spec = specOf(type)!
  return { type, inputs: defaultInputs(spec), buffer: valueBuffers(spec)[0].key, op: 'above_value', dir: 'up', value: String(spec.levels?.[0] ?? ''), otherKey: '', color: 0, ext: [] }
}

/** Kondisi backend dari draft, atau galat. */
export function buildCondition(d: CondDraft): { cond?: Record<string, unknown>; error: string | null } {
  const spec = specOf(d.type)
  if (!spec) return { error: 'Pilih indikator' }
  const inputs = normalizeInputs(spec, d.inputs)
  const out: Record<string, unknown> = { type: d.type, inputs, buffer: d.buffer, op: d.op }
  if (needsDir(d.op)) out.dir = d.dir
  if (isValueOp(d.op)) {
    if (ABSOLUTE_LEVEL.includes(d.type)) return { error: ABSOLUTE_MSG }
    const v = Number(d.value.trim().replace(',', '.'))
    if (!d.value.trim() || !Number.isFinite(v)) return { error: 'Nilai harus angka' }
    out.value = v
  } else if (isBufferOp(d.op)) {
    const o = otherOptions(d.type, inputs, d.buffer, d.ext).find((x) => x.value === d.otherKey)
    if (!o) return { error: 'Pilih garis pembanding' }
    out.other = o.other
  } else if (isColorOp(d.op)) out.color = d.color
  return { cond: out, error: null }
}

/** Draft dari kondisi tersimpan (untuk form ubah). */
export function conditionToDraft(c: Record<string, any>): CondDraft {
  const spec = specOf(c.type)
  const base = newDraft(spec ? c.type : 'MT5_RSI')
  if (!spec) return base
  const d: CondDraft = { ...base, inputs: normalizeInputs(spec, c.inputs ?? {}), buffer: c.buffer, op: c.op, dir: c.dir === 'down' ? 'down' : 'up',
    value: c.value !== undefined ? String(c.value) : base.value, color: typeof c.color === 'number' ? c.color : 0 }
  const o = c.other
  if (o) {
    if ('type' in o) {
      d.ext = [{ id: 'ext', type: o.type, inputs: o.inputs } as unknown as IndicatorInstance]
      d.otherKey = `inst:ext:${o.buffer}`
    } else d.otherKey = `self:${o.buffer}`
  }
  return d
}

const bufLabel = (type: string, key: string) => specOf(type)?.buffers.find((b) => b.key === key)?.label ?? key

/** Teks pendek satu kondisi, mis. "MACD(12,26,9) Main memotong Signal ke atas". */
export function describeCondition(c: Record<string, any>): string {
  const subject = mt5BufferText(c.type, c.inputs ?? {}, c.buffer)
  const up = c.dir === 'down' ? 'ke bawah' : 'ke atas'
  const target = (): string => {
    const o = c.other
    return !o ? '?' : 'type' in o ? mt5BufferText(o.type, o.inputs, o.buffer) : bufLabel(c.type, o.buffer)
  }
  switch (c.op as RuleOp) {
    case 'cross_value': return `${subject} melewati ${c.value} ${up}`
    case 'cross_buffer': return `${subject} memotong ${target()} ${up}`
    case 'color_change': return `${mt5Name(c.type, c.inputs ?? {})} berubah ke ${colorName(c.color ?? 0)}`
    case 'direction_change': return `${mt5Name(c.type, c.inputs ?? {})} berbalik ${c.dir === 'down' ? 'turun' : 'naik'}`
    case 'above_value': return `${subject} > ${c.value}`
    case 'below_value': return `${subject} < ${c.value}`
    case 'above_buffer': return `${subject} di atas ${target()}`
    case 'below_buffer': return `${subject} di bawah ${target()}`
    case 'color_is': return `${mt5Name(c.type, c.inputs ?? {})} berwarna ${colorName(c.color ?? 0)}`
    default: return String(c.op)
  }
}

export interface ExitSpec { kind: 'atr' | 'price'; period?: number; mult?: number; dist?: number }
const exitText = (label: string, e: ExitSpec | null | undefined) =>
  !e ? '' : e.kind === 'atr' ? `${label} ${e.mult}×ATR(${e.period})` : `${label} ${e.dist} harga`

/** Ringkasan bot di daftar. Strategi lain → null (pakai tampilan lama). */
export function describeBot(strategy: string, p: Record<string, any>): string | null {
  if (strategy !== 'indicator_rules') return null
  const side = (label: string, cs?: Record<string, any>[]) => cs && cs.length ? `${label}: ${cs.map(describeCondition).join(' DAN ')}` : ''
  return ['indicator_rules', side('Beli', p.entry_buy), side('Jual', p.entry_sell), exitText('SL', p.sl), exitText('TP', p.tp),
    p.exit_on_opposite ? 'tutup saat berlawanan' : ''].filter(Boolean).join(' · ')
}

export interface ExitDraft { kind: 'atr' | 'price' | 'none'; period: string; mult: string; dist: string }
export const exitDraft = (e: ExitSpec | null | undefined, fallback: ExitDraft['kind']): ExitDraft =>
  e ? { kind: e.kind, period: String(e.period ?? 14), mult: String(e.mult ?? 1.5), dist: String(e.dist ?? '') }
    : { kind: fallback, period: '14', mult: '1.5', dist: '' }

const num = (s: string) => Number(s.trim().replace(',', '.'))
export function buildExit(d: ExitDraft, label: string): { spec?: ExitSpec | null; error: string | null } {
  if (d.kind === 'none') return { spec: null, error: null }
  if (d.kind === 'atr') {
    const period = num(d.period), mult = num(d.mult)
    if (!Number.isInteger(period) || period < 2 || period > 200) return { error: `${label}: periode ATR bilangan bulat 2–200` }
    if (!(mult > 0 && mult <= 40)) return { error: `${label}: kali ATR harus >0 sampai 40` }
    return { spec: { kind: 'atr', period, mult }, error: null }
  }
  const dist = num(d.dist)
  if (!d.dist.trim() || !(dist > 0) || !Number.isFinite(dist)) return { error: `${label}: jarak harga harus angka > 0` }
  return { spec: { kind: 'price', dist }, error: null }
}

export interface RulesDraft {
  buy: CondDraft[]; sell: CondDraft[]; sl: ExitDraft; tp: ExitDraft; exitOpposite: boolean
}
export const emptyRules = (): RulesDraft => ({ buy: [], sell: [], sl: exitDraft(null, 'atr'), tp: exitDraft(null, 'none'), exitOpposite: false })
export function rulesFromParams(p: Record<string, any>): RulesDraft {
  return {
    buy: (p.entry_buy ?? []).map(conditionToDraft), sell: (p.entry_sell ?? []).map(conditionToDraft),
    sl: exitDraft(p.sl, 'atr'), tp: exitDraft(p.tp, 'none'), exitOpposite: p.exit_on_opposite === true,
  }
}

/** Parameter bentuk backend `{entry_buy?, entry_sell?, sl, tp?, exit_on_opposite}` atau galat. */
export function buildParams(r: RulesDraft): { params?: Record<string, unknown>; error: string | null } {
  if (r.buy.length === 0 && r.sell.length === 0) return { error: 'Isi minimal satu kondisi di sisi Beli atau Jual' }
  const out: Record<string, unknown> = {}
  for (const [key, label, list] of [['entry_buy', 'Beli', r.buy], ['entry_sell', 'Jual', r.sell]] as const) {
    if (list.length === 0) continue
    const conds: Record<string, unknown>[] = []
    for (const [i, d] of list.entries()) {
      const b = buildCondition(d)
      if (b.error || !b.cond) return { error: `${label} kondisi ${i + 1}: ${b.error}` }
      conds.push(b.cond)
    }
    out[key] = conds
  }
  const sl = buildExit(r.sl, 'SL')
  if (sl.error || !sl.spec) return { error: sl.error ?? 'SL wajib' }
  out.sl = sl.spec
  const tp = buildExit(r.tp, 'TP')
  if (tp.error) return { error: tp.error }
  if (tp.spec) out.tp = tp.spec
  out.exit_on_opposite = r.exitOpposite
  return { params: out, error: null }
}

export { colorBuffers, valueBuffers }
