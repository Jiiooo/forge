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

// ---- TF kustom (T17-2): M<n> 1..1439, H<n> 1..23, D<n> 2..7; cermin backend/forge/timeframes.py ----
export type CustomUnit = 'M' | 'H' | 'D'
export const CUSTOM_RANGE: Record<CustomUnit, [number, number]> = { M: [1, 1439], H: [1, 23], D: [2, 7] }
const UNIT_MS: Record<CustomUnit, number> = { M: 60_000, H: 3_600_000, D: DAY }
const OFFICIAL_INTRADAY = new Set([...MS.values()].filter((v) => v < DAY))

/** {unit, n} untuk 'M45'; null bila bukan TF kustom sah (resmi, di luar batas, atau durasinya sama dengan TF resmi). */
export function parseCustom(tf: unknown): { unit: CustomUnit; n: number } | null {
  if (typeof tf !== 'string' || MS.has(tf)) return null
  const m = /^([MHD])([1-9]\d{0,3})$/.exec(tf)
  if (!m) return null
  const unit = m[1] as CustomUnit, n = Number(m[2])
  const [lo, hi] = CUSTOM_RANGE[unit]
  if (n < lo || n > hi || OFFICIAL_INTRADAY.has(n * UNIT_MS[unit])) return null
  return { unit, n }
}
export const isCustomTf = (x: unknown): boolean => parseCustom(x) !== null
/** Nama TF kustom dari angka + satuan, atau null bila di luar batas / sama dengan TF resmi. */
export function makeCustomTf(unit: CustomUnit, n: number): Tf | null {
  const name = `${unit}${n}`
  return Number.isInteger(n) && (MS.has(name) || parseCustom(name)) ? name : null
}

export const isTf = (x: unknown): x is Tf => typeof x === 'string' && (MS.has(x) || parseCustom(x) !== null)
/** Durasi 1 candle (ms). MN1 ≈ 31 hari (bulan tidak sama panjang). */
export function tfMs(tf: Tf): number {
  const v = MS.get(tf)
  if (v !== undefined) return v
  const c = parseCustom(tf)
  return c ? c.n * UNIT_MS[c.unit] : 0
}

/** Kunci periode KLineChart dari nama TF ('M15' → menit/15). */
export function tfPeriod(tf: Tf): { type: 'minute' | 'hour' | 'day' | 'week' | 'month'; span: number } {
  if (tf === 'MN1') return { type: 'month', span: 1 }
  if (tf === 'W1') return { type: 'week', span: 1 }
  const span = Number(tf.slice(1)) || 1
  if (parseCustom(tf)) return { type: tf[0] === 'M' ? 'minute' : tf[0] === 'H' ? 'hour' : 'day', span }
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
  const m = /^(\d{0,4})([mhdw])$/i.exec(text.trim())
  if (!m) return null
  const letter = m[2].toUpperCase()
  const name = `${letter}${m[1] || '1'}`
  return isTf(name) ? name : null
}

const UNIT_WORD: Record<CustomUnit, string> = { M: 'menit', H: 'jam', D: 'hari' }
export interface CustomDraft { tf: Tf | null; preview: string; error: string }

/** Hasil mengetik angka + satuan di "Buat timeframe sendiri": TF sah + pratinjau, atau pesan ramah. */
export function describeCustom(unit: CustomUnit, text: string): CustomDraft {
  const t = text.trim()
  if (!t) return { tf: null, preview: '', error: '' }
  const [lo, hi] = CUSTOM_RANGE[unit]
  const word = UNIT_WORD[unit]
  if (!/^\d{1,4}$/.test(t) || Number(t) < lo || Number(t) > hi) {
    return { tf: null, preview: '', error: `Isi angka bulat ${lo} sampai ${hi} (satuan ${word}).` }
  }
  const n = Number(t)
  const name = `${unit}${n}`
  if (MS.has(name)) return { tf: name, preview: `1 candle = ${n} ${word} (sudah ada di daftar)`, error: '' }
  if (parseCustom(name)) return { tf: name, preview: `1 candle = ${n} ${word}`, error: '' }
  const same = ROWS.find((r) => r.ms === n * UNIT_MS[unit])
  return { tf: null, preview: '', error: same ? `Itu sama dengan ${tfLabel(same.name)}. Pakai ${same.name} dari daftar.` : 'Timeframe ini tidak bisa dibuat.' }
}
