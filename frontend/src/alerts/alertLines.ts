// Bagian murni alert di chart dan dialog (Tahap 4 T5): daftar garis, peringatan sisi harga, label kondisi.
import type { AlertCond, AlertRow } from '../api'

export const COND_LABEL: Record<AlertCond, string> = { cross: 'Crossing', up: 'Naik di atas', down: 'Turun di bawah' }
export const MAX_MESSAGE = 200
/** Alat gambar yang bisa dipasangi alert (T5-6). */
export const DRAWING_ALERT_TOOLS = new Set(['hline', 'hray', 'trendline', 'ray', 'parallel'])
const TOOL_LABEL: Record<string, string> = {
  hline: 'Garis horizontal', hray: 'Sinar horizontal', trendline: 'Trendline', ray: 'Ray', parallel: 'Kanal paralel',
}
const LINE_LABEL = { main: 'garis utama', upper: 'garis atas', lower: 'garis bawah' } as const
const COND_SIGN: Record<AlertCond, string> = { cross: '×', up: '>', down: '<' }

/** Ringkasan alert gambar/indikator untuk tab Alert; null untuk alert harga biasa. */
export function alertSummary(a: AlertRow): string | null {
  const ref = a.ref
  if (!ref || (a.kind ?? 'price') === 'price') return null
  if ('drawing_id' in ref) {
    const line = ref.tool === 'parallel' && ref.line !== 'main' ? ` (${LINE_LABEL[ref.line]})` : ''
    return `${TOOL_LABEL[ref.tool] ?? ref.tool}${line} · ${ref.tf}`
  }
  const name = `${ref.ind.toUpperCase()}(${ref.n}) ${ref.tf}`
  return ref.ind === 'rsi' ? `${name} ${COND_SIGN[a.cond]} ${ref.value}` : `${name} · harga ${COND_LABEL[a.cond].toLowerCase()}`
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
