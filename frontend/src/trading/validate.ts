// Validasi order di browser. Aturannya sama dengan backend/tradedesk/orders.py `validate`; server tetap memeriksa ulang.
import type { OrderType, Side, SymbolSpec } from '../api'

/** Bulatkan lot ke kelipatan volume_step terdekat dan jepit di rentang min/max. */
export function roundLot(v: number, spec: Pick<SymbolSpec, 'volume_min' | 'volume_max' | 'volume_step'>): number {
  if (!Number.isFinite(v)) return spec.volume_min
  const steps = Math.round(v / spec.volume_step)
  const out = Math.min(spec.volume_max, Math.max(spec.volume_min, steps * spec.volume_step))
  return Number(out.toFixed(decimalsOf(spec.volume_step)))
}

export function decimalsOf(step: number): number {
  const s = String(step)
  return s.includes('e-') ? Number(s.split('e-')[1]) : (s.split('.')[1]?.length ?? 0)
}

export interface Draft {
  side: Side
  type: OrderType
  volume: number
  price?: number   // wajib untuk limit/stop
  sl?: number
  tp?: number
}

/** null = valid; selain itu pesan error dalam Bahasa Indonesia. */
export function validateDraft(d: Draft, spec: SymbolSpec, bid: number, ask: number, maxLot: number): string | null {
  if (!Number.isFinite(d.volume) || d.volume <= 0) return 'Lot harus angka positif'
  if (d.volume < spec.volume_min - 1e-9 || d.volume > spec.volume_max + 1e-9)
    return `Lot harus antara ${spec.volume_min} dan ${spec.volume_max}`
  const n = d.volume / spec.volume_step
  if (Math.abs(n - Math.round(n)) > 1e-6) return `Lot harus kelipatan ${spec.volume_step}`
  if (d.volume > maxLot + 1e-9) return `Lot melebihi batas akun (${maxLot})`
  if (!bid || !ask) return 'Harga simbol belum tersedia'
  const stops = spec.trade_stops_level * spec.point
  let ref: number
  if (d.type === 'market') {
    ref = d.side === 'buy' ? bid : ask
  } else {
    const p = d.price
    if (!p || p <= 0) return 'Harga order wajib diisi'
    const ok = d.type === 'limit'
      ? (d.side === 'buy' ? p <= ask - stops : p >= bid + stops)
      : (d.side === 'buy' ? p >= ask + stops : p <= bid - stops)
    if (!ok) return `Harga ${d.type} ${d.side} berada di sisi yang salah atau terlalu dekat harga sekarang`
    ref = p
  }
  return checkSlTp(d.side, d.sl, d.tp, ref, stops)
}

export function checkSlTp(side: Side, sl: number | undefined, tp: number | undefined, ref: number, stops: number): string | null {
  if (sl) {
    if ((side === 'buy' && sl > ref - stops) || (side === 'sell' && sl < ref + stops))
      return 'SL berada di sisi yang salah atau terlalu dekat harga'
  }
  if (tp) {
    if ((side === 'buy' && tp < ref + stops) || (side === 'sell' && tp > ref - stops))
      return 'TP berada di sisi yang salah atau terlalu dekat harga'
  }
  return null
}

/** Angka dari input teks; kosong = undefined. Koma desimal (HP berbahasa Indonesia) diterima. */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.')
  if (!t) return undefined
  const v = Number(t)
  return Number.isFinite(v) ? v : NaN
}

export const fmt = (v: number | null | undefined, digits: number) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits))
export const money = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
