// Bagian murni alert di chart dan dialog (Tahap 4 T5): daftar garis, peringatan sisi harga, label kondisi.
import type { AlertCond, AlertRow, Mt5AlertRef } from '../api'
import { specOf } from '../indicators/mt5/specs'
import type { IndicatorSpec, Inputs } from '../indicators/mt5/types'

export const COND_LABEL: Record<AlertCond, string> = { cross: 'Crossing', up: 'Naik di atas', down: 'Turun di bawah' }
export const MAX_MESSAGE = 200
/** Alat gambar yang bisa dipasangi alert (T5-6). */
export const DRAWING_ALERT_TOOLS = new Set(['hline', 'hray', 'trendline', 'ray', 'parallel'])
const TOOL_LABEL: Record<string, string> = {
  hline: 'Garis horizontal', hray: 'Sinar horizontal', trendline: 'Trendline', ray: 'Ray', parallel: 'Kanal paralel',
}
const LINE_LABEL = { main: 'garis utama', upper: 'garis atas', lower: 'garis bawah' } as const
const COND_SIGN: Record<AlertCond, string> = { cross: '×', up: '>', down: '<' }

/** Ringkasan alert gambar/indikator untuk tab Alert (`describeAlert`); null untuk alert harga biasa. */
export const describeAlert = (a: AlertRow): string | null => alertSummary(a)
export function alertSummary(a: AlertRow): string | null {
  const ref = a.ref
  if (!ref || (a.kind ?? 'price') === 'price') return null
  if ('drawing_id' in ref) {
    const line = ref.tool === 'parallel' && ref.line !== 'main' ? ` (${LINE_LABEL[ref.line]})` : ''
    return `${TOOL_LABEL[ref.tool] ?? ref.tool}${line} · ${ref.tf}`
  }
  if ('type' in ref) return describeMt5(ref, a.cond)
  const name = `${ref.ind.toUpperCase()}(${ref.n}) ${ref.tf}`
  return ref.ind === 'rsi' ? `${name} ${COND_SIGN[a.cond]} ${ref.value}` : `${name} · harga ${COND_LABEL[a.cond].toLowerCase()}`
}
/** Alert indikator bentuk lama ({ind, n, tf}); UI hanya membuat bentuk MT5 (R7). */
export const isLegacyIndicator = (a: AlertRow): boolean => a.kind === 'indicator' && !!a.ref && 'ind' in a.ref

/** Nama pendek + input angka, mis. "MACD(12,26,9)"; tipe tak dikenal → tipe apa adanya. */
export function mt5Name(type: string, inputs: Inputs, spec = specOf(type)): string {
  const nums = spec ? spec.inputs.filter((d) => d.type === 'int' || d.type === 'float').map((d) => inputs[d.key]) : []
  const short = type.replace(/^MT5_/, '')
  return nums.length ? `${short}(${nums.join(',')})` : short
}
const bufLabel = (spec: IndicatorSpec | undefined, key: string) => spec?.buffers.find((b) => b.key === key)?.label ?? key
const valueBuffers = (spec: IndicatorSpec | undefined) => spec?.buffers.filter((b) => b.style !== 'none') ?? []
/** Satu buffer nilai → nama indikator saja; beberapa → "MACD(...) Signal". */
export function mt5BufferText(type: string, inputs: Inputs, buffer: string): string {
  const spec = specOf(type)
  const name = mt5Name(type, inputs, spec)
  return valueBuffers(spec).length > 1 ? `${name} ${bufLabel(spec, buffer)}` : name
}
const DIR_UP_DOWN = { up: ' ke atas', down: ' ke bawah', cross: '' } as const
const FLIP: Record<AlertCond, string> = { up: 'berbalik naik', down: 'berbalik turun', cross: 'berbalik arah' }
/** Opsi 1-based untuk manusia: warna 1, warna 2, ... */
export const colorName = (i: number): string => `warna ${i + 1}`

/** Deskripsi alert MT5 yang terbaca, mis. "MACD(12,26,9) Main memotong Signal ke atas · H1". */
export function describeMt5(ref: Mt5AlertRef, cond: AlertCond): string {
  const subject = mt5BufferText(ref.type, ref.inputs, ref.buffer)
  let body: string
  if (ref.op === 'cross_value') body = `${subject} melewati ${ref.value}${DIR_UP_DOWN[cond]}`
  else if (ref.op === 'cross_buffer') {
    const o = ref.other
    const target = !o ? '?' : 'type' in o ? mt5BufferText(o.type, o.inputs, o.buffer)
      : bufLabel(specOf(ref.type), o.buffer)
    body = `${subject} memotong ${target}${DIR_UP_DOWN[cond]}`
  } else if (ref.op === 'color_change') {
    body = `${mt5Name(ref.type, ref.inputs)} berubah ke ${colorName(ref.color ?? 0)}`
  } else body = `${mt5Name(ref.type, ref.inputs)} ${FLIP[cond]}`
  return `${body} · ${ref.tf}`
}

export const ALERT_COLOR = '#ff9800'
export const ALERT_COLOR_OFF = '#787b86'

export interface AlertLine {
  id: string
  price: number
  version: number
  cond: AlertCond
  message: string
  monitored: boolean
}

/** Garis untuk alert aktif pada simbol yang tampil. Akun tidak dipantau → monitored=false (garis abu-abu putus-putus). */
export function alertLinesFor(alerts: AlertRow[], symbol: string, monitored: boolean): AlertLine[] {
  return alerts.filter((a) => a.status === 'active' && a.symbol === symbol && (a.kind ?? 'price') === 'price')
    .map((a) => ({ id: a.id, price: a.price, version: a.version, cond: a.cond, message: a.message, monitored }))
}

export const alertLinesKey = (lines: AlertLine[]) => lines.map((l) => `${l.id}:${l.price}:${l.version}:${l.monitored}`).join('|')

/** Catatan review T1: alert satu arah yang bid-nya sudah di sisi tujuan tidak langsung terpicu. */
export function sideWarning(cond: AlertCond, price: number, bid: number | null): string | null {
  if (bid === null || !Number.isFinite(price)) return null
  if (cond === 'up' && bid > price) {
    return 'Harga sudah di atas level ini; alert hanya terpicu setelah harga turun lalu naik lagi melewatinya.'
  }
  if (cond === 'down' && bid < price) {
    return 'Harga sudah di bawah level ini; alert hanya terpicu setelah harga naik lalu turun lagi melewatinya.'
  }
  return null
}

export interface DraftCheck { price?: number; error: string | null }
/** Validasi isian dialog. Harga memakai koma atau titik desimal. */
export function checkDraft(priceText: string, message: string): DraftCheck {
  const price = Number(priceText.trim().replace(',', '.'))
  if (!priceText.trim() || !Number.isFinite(price) || price <= 0) return { error: 'Harga harus angka lebih dari 0' }
  if (message.length > MAX_MESSAGE) return { error: `Pesan maksimal ${MAX_MESSAGE} karakter` }
  return { price, error: null }
}

export const ALERT_TFS = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'] as const
export type IndKind = 'rsi' | 'sma' | 'ema'

export interface IndDraft { ind: IndKind; n: string; tf: string; value: string }
export interface IndCheck { ref?: Record<string, unknown>; error: string | null }
/** Validasi isian alert indikator: n bulat 2–500; RSI wajib nilai 0–100 (MA dibandingkan dengan harga close). */
export function checkIndicator(d: IndDraft, message: string): IndCheck {
  const n = Number(d.n)
  if (!Number.isInteger(n) || n < 2 || n > 500) return { error: 'Periode harus bilangan bulat 2–500' }
  if (message.length > MAX_MESSAGE) return { error: `Pesan maksimal ${MAX_MESSAGE} karakter` }
  const ref: Record<string, unknown> = { ind: d.ind, n, tf: d.tf }
  if (d.ind === 'rsi') {
    const v = Number(d.value.trim().replace(',', '.'))
    if (!d.value.trim() || !Number.isFinite(v) || v < 0 || v > 100) return { error: 'Nilai RSI harus 0–100' }
    ref.value = v
  }
  return { ref, error: null }
}
