import type { Tf } from '../timeframes'
import { isCustomTf, tfMs } from '../timeframes'

/** Fungsi murni timer candle (T9-4): waktu tutup bar, format hitung mundur, skew jam server. */

const MIN = 60_000
const DAY = 86_400_000
export const SKEW_LIMIT_MS = 60_000
export const STALE_AFTER_MS = 2 * MIN   // lewat batas ini sejak tutup bar → pasar dianggap tutup/tanpa tick

/** Waktu tutup bar (UTC ms) dari waktu buka bar. `offsetMs` = jam broker − UTC: TF intraday kustom (M45, H5, ...)
 *  berakhir paling lambat di awal hari broker berikutnya, jadi kotak terakhir hari bisa lebih pendek dari durasinya. */
export function barCloseMs(barStart: number, tf: Tf, offsetMs = 0): number {
  if (tf === 'D1') return barStart + DAY
  if (tf === 'W1') return barStart + 7 * DAY
  if (tf === 'MN1') {
    const d = new Date(barStart)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  }
  const nominal = barStart + tfMs(tf)
  if (!isCustomTf(tf) || tfMs(tf) >= DAY) return nominal
  const local = barStart + offsetMs
  return Math.min(nominal, (Math.floor(local / DAY) + 1) * DAY - offsetMs)
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** `mm:ss`, `hh:mm:ss` (≥1 jam), `Nd hh:mm` (≥1 hari). ≤0 → null. */
export function formatCountdown(ms: number, tf?: Tf): string | null {
  if (!(ms > 0)) return null
  const s = Math.floor(ms / 1000)
  const days = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (days >= 1 || tf === 'W1' || tf === 'MN1') return `${days}d ${p2(h)}:${p2(m)}`
  if (h >= 1) return `${p2(h)}:${p2(m)}:${p2(sec)}`
  return `${p2(m)}:${p2(sec)}`
}

/** EMA 0.9/0.1 dari sampel `quote.time_ms − Date.now()`; sampel di luar ±60 dtk diabaikan. */
export function updateSkew(prev: number | null, sample: number): number | null {
  if (!Number.isFinite(sample) || Math.abs(sample) > SKEW_LIMIT_MS) return prev
  return prev === null ? sample : prev * 0.9 + sample * 0.1
}
