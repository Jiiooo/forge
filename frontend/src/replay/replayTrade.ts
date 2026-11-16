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
