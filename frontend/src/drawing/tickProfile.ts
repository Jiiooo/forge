// Volume profile dari tick (T5-5): data profil diambil dari server saat gambar dimuat dan disimpan di cache memori
// (tidak ada di DB). Overlay menggambar dari cache; selesai memuat → redraw lewat callback.
import { api } from '../api'

export interface ProfileData {
  bins: { lo: number; hi: number; vol: number }[]
  poc_index: number | null
  va_lo_index: number | null
  va_hi_index: number | null
  ticks: number
  volume_kind: 'real' | 'tick_count'
  price_min: number | null
  price_max: number | null
  from_ms: number
  to_ms: number
}
export type ProfileState = { status: 'loading' } | { status: 'ready'; data: ProfileData } | { status: 'error'; message: string }

export interface ProfileSource {
  accountId: string
  symbol: string
  onError: (message: string) => void
}

let source: ProfileSource | null = null
const cache = new Map<string, ProfileState>()

/** Akun/simbol aktif + penerima error (toast). Error lama dibuang agar bisa dicoba lagi saat gambar dimuat ulang. */
export function setProfileSource(s: ProfileSource | null) {
  source = s
  for (const [k, v] of cache) if (v.status === 'error') cache.delete(k)
}
export const clearProfileCache = () => cache.clear()

/** Status profil untuk rentang [t0, t1]; mulai memuat bila belum ada. `onChange` dipanggil saat data/error datang. */
export function getProfile(t0: number, t1: number, onChange: () => void): ProfileState | null {
  if (!source) return null
  const a = Math.min(t0, t1), b = Math.max(t0, t1)
  if (!(b > a)) return null
  const { accountId, symbol, onError } = source
  const key = `${accountId}|${symbol}|${a}|${b}`
  const hit = cache.get(key)
  if (hit) return hit
  cache.set(key, { status: 'loading' })
  api.volumeProfile(accountId, symbol, a, b).then(
    (data) => { cache.set(key, { status: 'ready', data }); onChange() },
    (e: Error) => { cache.set(key, { status: 'error', message: e.message }); onError(`Volume profile: ${e.message}`); onChange() },
  )
  return { status: 'loading' }
}
