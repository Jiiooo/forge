// Daftar timeframe: satu sumber shared/timeframes.json (dibaca juga backend, forge/timeframes.py).
import doc from '../../shared/timeframes.json'

/** Nama timeframe, mis. 'M15', 'H4', 'D1'. Bertipe string supaya TF kustom (T17-2) bisa menyusul. */
export type Tf = string

interface Row { name: string; ms: number | null; group: string; calendar?: boolean }
const ROWS = doc.timeframes as Row[]

export const TIMEFRAMES: readonly Tf[] = ROWS.map((r) => r.name)
export const DEFAULT_FAVORITES: readonly Tf[] = doc.defaultFavorites
export const TF_GROUPS: readonly { group: string; tfs: Tf[] }[] =
  ['Menit', 'Jam', 'Hari'].map((g) => ({ group: g, tfs: ROWS.filter((r) => r.group === g).map((r) => r.name) }))

const DAY = 86_400_000
const MS = new Map<string, number>(ROWS.map((r) => [r.name, r.ms ?? 31 * DAY]))   // MN1 = kalender, 31 hari hanya perkiraan

export const isTf = (x: unknown): x is Tf => typeof x === 'string' && MS.has(x)
/** Durasi 1 candle (ms). MN1 ≈ 31 hari (bulan tidak sama panjang). */
export const tfMs = (tf: Tf): number => MS.get(tf) ?? 0

/** Kunci periode KLineChart dari nama TF ('M15' → menit/15). */
export function tfPeriod(tf: Tf): { type: 'minute' | 'hour' | 'day' | 'week' | 'month'; span: number } {
  if (tf === 'MN1') return { type: 'month', span: 1 }
  if (tf === 'W1') return { type: 'week', span: 1 }
  const span = Number(tf.slice(1)) || 1
  return { type: tf[0] === 'M' ? 'minute' : tf[0] === 'H' ? 'hour' : 'day', span }
}

/** Nama ramah untuk orang awam: 'H4' → '4 jam', 'MN1' → '1 bulan'. */
export function tfLabel(tf: Tf): string {
  if (tf === 'MN1') return '1 bulan'
  if (tf === 'W1') return '1 minggu'
  const n = Number(tf.slice(1)) || 1
  return `${n} ${tf[0] === 'M' ? 'menit' : tf[0] === 'H' ? 'jam' : 'hari'}`
}

/** Pintasan ketik 'angka+huruf' ('2h' → 'H2', '15m' → 'M15', 'w' → 'W1'). null bila tidak dikenal. */
export function parseTfShortcut(text: string): Tf | null {
  const m = /^(\d{0,2})([mhdw])$/i.exec(text.trim())
  if (!m) return null
  const letter = m[2].toUpperCase()
  const name = `${letter}${m[1] || '1'}`
  return isTf(name) ? name : null
}
