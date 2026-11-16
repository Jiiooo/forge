// "Buka di chart" (T13B-3): hanya mengubah akun + simbol (prefs/slot aktif). Tidak menyentuh order atau posisi.
import type { Tf } from '../api'
import type { UiPrefs } from '../store'

export function openInChartPrefs(p: UiPrefs, accountId: string, symbol: string): UiPrefs {
  const cur = p.perAccount[accountId] ?? { symbol, tf: 'M15' as Tf }
  return { ...p, account: accountId, perAccount: { ...p.perAccount, [accountId]: { ...cur, symbol } } }
}
