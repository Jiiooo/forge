// Daftar input dari pindaian source Pine: `nama = input.int/float/bool/string/source/color(...)` → InputDef skema 7B.
// Input yang tidak terbaca (default berupa ekspresi, options angka, input.timeframe, dst.) tampil dengan nilai bawaan,
// non-aktif, dan tidak dikirim ke mesin: tidak menebak.
import type { InputDef, InputValue, Inputs } from '../indicators/mt5/types'
import { lineOf, maskSource, matchParen, splitArgs } from './scan'

export const PINE_COLORS: Record<string, string> = {
  aqua: '#00BCD4', black: '#363A45', blue: '#2962FF', fuchsia: '#E040FB', gray: '#787B86', green: '#4CAF50',
  lime: '#00E676', maroon: '#880E4F', navy: '#311B92', olive: '#808000', orange: '#FF9800', purple: '#9C27B0',
  red: '#F23645', silver: '#B2B5BE', teal: '#089981', white: '#FFFFFF', yellow: '#FDD835',
}
export const PINE_SOURCES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume']

export interface PineInput { def: InputDef; line: number; readable: boolean }

const POSITIONAL: Record<string, string[]> = {
  int: ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group', 'confirm'],
  float: ['defval', 'title', 'minval', 'maxval', 'step', 'tooltip', 'inline', 'group', 'confirm'],
  bool: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm'],
  string: ['defval', 'title', 'options', 'tooltip', 'inline', 'group', 'confirm'],
  source: ['defval', 'title', 'tooltip', 'inline', 'group'],
  color: ['defval', 'title', 'tooltip', 'inline', 'group', 'confirm'],
}

const strLit = (t: string): string | null => {
  const m = /^(["'])((?:\\.|(?!\1).)*)\1$/s.exec(t.trim())
  return m ? m[2].replace(/\\(.)/g, '$1') : null
}
const numLit = (t: string): number | null => {
  const s = t.trim().replace(/^\+/, '')
  return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : null
}

function namedArgs(kind: string, args: string[]): Record<string, string> | null {
  const out: Record<string, string> = {}
  const order = POSITIONAL[kind]
  let pos = 0
  for (const a of args) {
    const m = /^([A-Za-z_]\w*)\s*=(?!=)\s*(.*)$/s.exec(a)
    if (m) out[m[1]] = m[2]
    else { if (pos >= order.length) return null; out[order[pos++]] = a }
  }
  return out
}

function parseOne(kind: string, key: string, a: Record<string, string>, line: number): PineInput {
  const label = a.title !== undefined ? (strLit(a.title) ?? key) : key
  const bad = (type: InputDef['type'], def: InputValue): PineInput => ({ def: { key, label, type, default: def, disabled: true }, line, readable: false })
  const raw = a.defval
  switch (kind) {
    case 'int': case 'float': {
      const v = raw === undefined ? null : numLit(raw)
      const min = a.minval === undefined ? undefined : numLit(a.minval)
      const max = a.maxval === undefined ? undefined : numLit(a.maxval)
      if (v === null || min === null || max === null || a.options !== undefined) return bad(kind, v ?? 0)
      return { def: { key, label, type: kind, default: v, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }, line, readable: true }
    }
    case 'bool': {
      const v = raw?.trim()
      return v === 'true' || v === 'false' ? { def: { key, label, type: 'bool', default: v === 'true' }, line, readable: true } : bad('bool', false)
    }
    case 'string': {
      const v = raw === undefined ? null : strLit(raw)
      if (v === null) return bad('string', '')
      if (a.options === undefined) return { def: { key, label, type: 'string', default: v }, line, readable: true }
      const list = /^\[(.*)\]$/s.exec(a.options.trim())
      const items = list ? splitArgs(list[1]).map(strLit) : null
      if (!items || items.length === 0 || items.some((x) => x === null) || !items.includes(v)) return bad('string', v)
      return { def: { key, label, type: 'enum', default: v, options: (items as string[]).map((x) => ({ value: x, label: x })) }, line, readable: true }
    }
    case 'source': {
      const v = raw?.trim() ?? ''
      return PINE_SOURCES.includes(v)
        ? { def: { key, label, type: 'enum', default: v, options: PINE_SOURCES.map((x) => ({ value: x, label: x })) }, line, readable: true }
        : bad('enum', 'close')
    }
    default: {   // color
      const v = raw?.trim() ?? ''
      const named = /^color\.(\w+)$/.exec(v)
      const hex = /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : named ? PINE_COLORS[named[1]] : undefined
      return hex ? { def: { key, label, type: 'color', default: hex }, line, readable: true } : bad('color', '#787B86')
    }
  }
}

const DECL = /(?<![\w.])(?:(?:const|simple|series|var)\s+)*(?:(?:int|float|bool|string|color)\s+)?([A-Za-z_]\w*)\s*=(?!=)\s*input(?:\s*\.\s*(\w+))?\s*\(/g

/** Input tingkat atas, urut kemunculan. Nama ganda: kemunculan pertama yang dipakai. */
export function scanInputs(src: string): PineInput[] {
  const masked = maskSource(src)
  const out: PineInput[] = []
  const seen = new Set<string>()
  for (const m of masked.matchAll(DECL)) {
    const key = m[1]
    if (seen.has(key)) continue
    seen.add(key)
    const kind = m[2] ?? ''
    const line = lineOf(src, m.index ?? 0)
    const open = (m.index ?? 0) + m[0].length - 1
    const close = matchParen(src, open)
    const args = close < 0 || !POSITIONAL[kind] ? null : namedArgs(kind, splitArgs(src.slice(open + 1, close)))
    if (!args) { out.push({ def: { key, label: key, type: 'string', default: '', disabled: true }, line, readable: false }); continue }
    out.push(parseOne(kind, key, args, line))
  }
  return out
}

/** Hanya input terbaca yang nilainya berbeda dari bawaan dikirim ke mesin (kunci = nama variabel). */
export function overrides(inputs: PineInput[], values: Inputs): Record<string, InputValue> {
  const o: Record<string, InputValue> = {}
  for (const p of inputs) {
    if (!p.readable) continue
    const v = values[p.def.key]
    if (v !== undefined && v !== p.def.default) o[p.def.key] = v
  }
  return o
}
