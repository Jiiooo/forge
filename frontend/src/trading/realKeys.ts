import type { RealKeys } from '../api'

/** Akun REAL atau CONTEST: order hanya lewat kunci tiga lapis (T7A-5). */
export const isRealMode = (mode: string | null | undefined): boolean => mode === 'real' || mode === 'contest'

/** Kunci server + akun lengkap (kunci bot dicek terpisah di tab Bot). */
export const keysOpen = (k: RealKeys | null | undefined): boolean => !!k && k.server_allowed && k.account_enabled && k.identity_ok

/** Boleh mengirim order: demo selalu, real/contest hanya bila kunci 1–2 lengkap. Mode lain/tidak diketahui: tidak. */
export function tradeUnlocked(mode: string | null | undefined, keys: RealKeys | null | undefined): boolean {
  if (mode === 'demo') return true
  return isRealMode(mode) && keysOpen(keys)
}

/** Teks kunci yang masih kurang (kosong bila lengkap). */
export function missingKeys(keys: RealKeys | null | undefined): string[] {
  if (!keys) return ['status kunci belum dimuat']
  const out: string[] = []
  if (!keys.server_allowed) out.push('kunci server (TRADEDESK_ALLOW_REAL)')
  if (!keys.account_enabled) out.push('kunci akun')
  else if (!keys.identity_ok) out.push('identitas akun berubah, nyalakan ulang kunci akun')
  return out
}
