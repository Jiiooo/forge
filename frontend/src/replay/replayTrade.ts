// Logika murni "Replay trade ini" (Tahap 11 D12-D14). Tanpa efek samping, tanpa jalur order.
import type { Tf } from '../api'
import { bucketStart, tfMs } from './controller'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
export const LEAD_BARS = 100

/** D13: TF otomatis dari durasi trade. */
export function tfForDuration(ms: number): Tf {
  if (ms < 2 * HOUR) return 'M1'
  if (ms < 12 * HOUR) return 'M5'
  if (ms < 3 * DAY) return 'M15'
  if (ms < 14 * DAY) return 'H1'
  return 'H4'
}

/** Awal bar TF yang memuat open_ms, mundur 100 bar. */
export function startMs(openMs: number, tf: Tf): number {
  return bucketStart(openMs, tf) - LEAD_BARS * tfMs(tf)
}

export interface TradeDeal { ticket: number; time_ms: number; entry: string; side: string; price: number; volume: number; profit: number }

/** Deal penutup (out / inout / out_by). Deal 'in' hanya pembuka. */
export const exitDeals = (deals: TradeDeal[]): TradeDeal[] => deals.filter((d) => d.entry !== 'in')

/** D14/P2: exit baru terlihat setelah kursor replay mencapai waktunya. */
export function visibleExits(deals: TradeDeal[], cursorTime: number | null): TradeDeal[] {
  if (cursorTime === null) return []
  return exitDeals(deals).filter((d) => cursorTime >= d.time_ms)   // kursor = awal bar: tidak pernah membocorkan lebih awal
}

export interface SltpRow { time_ms: number; sl: number | null; tp: number | null; prev_sl: number | null; prev_tp: number | null; exact: number; source?: string }
export interface SltpSegment { from: number; to: number; price: number; kind: 'sl' | 'tp'; exact: boolean; changed: boolean }

/** D10: segmen SL/TP bertangga. Perubahan dengan time_ms > cursor tidak ditampilkan; segmen terakhir berakhir di min(cursor, end).
 *  Riwayat kosong -> datar dari initial. Nilai null -> tidak ada segmen (putus). Baris baseline (prev null/null) tidak dihitung sebagai perubahan. */
export function sltpSegments(rows: SltpRow[], open_ms: number, end_ms: number, cursor: number,
                             initial: { sl: number | null; tp: number | null }): SltpSegment[] {
  const last = Math.min(cursor, end_ms)
  if (last < open_ms) return []
  const sorted = [...rows].sort((a, b) => a.time_ms - b.time_ms).filter((r) => r.time_ms <= cursor)
  const out: SltpSegment[] = []
  for (const kind of ['sl', 'tp'] as const) {
    let price = initial[kind], from = open_ms, exact = true, changed = false
    const flush = (to: number) => { if (price != null && to > from) out.push({ from, to, price, kind, exact, changed }) }
    for (const r of sorted) {
      const isBase = r.source !== undefined ? r.source === 'awal' : (r.prev_sl === null && r.prev_tp === null)   // SL dipasang belakangan (prev null) bukan baseline
      const v = r[kind]
      if (isBase) { if (r.time_ms <= open_ms || price == null) { price = v; } continue }
      if (v === price) continue
      const t = Math.min(Math.max(r.time_ms, open_ms), last)
      flush(t)
      price = v; from = t; exact = r.exact !== 0; changed = true
    }
    flush(last)
  }
  return out
}
