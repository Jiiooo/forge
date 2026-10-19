// Bagian murni alert di chart dan dialog (Tahap 4 T5): daftar garis, peringatan sisi harga, label kondisi.
import type { AlertCond, AlertRow } from '../api'

export const COND_LABEL: Record<AlertCond, string> = { cross: 'Crossing', up: 'Naik di atas', down: 'Turun di bawah' }
export const MAX_MESSAGE = 200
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
  return alerts.filter((a) => a.status === 'active' && a.symbol === symbol)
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
