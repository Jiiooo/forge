export const fmtMoney = (v: number | null | undefined, cur = ''): string =>
  v == null ? '—' : `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? ` ${cur}` : ''}`
export const fmtPlain = (v: number | null | undefined): string =>
  v == null ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const fmtPct = (v: number | null | undefined): string => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)
export const fmtR = (v: number | null | undefined): string => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}R`)
export const signClass = (v: number | null | undefined): string => (v == null || v === 0 ? '' : v > 0 ? 'up' : 'down')
export function fmtTime(ms: number | null | undefined): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
export const fmtClock = (ms: number): string => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
export const SLTP_SOURCE: Record<string, string> = { awal: 'Awal', forge: 'Forge', tradedesk: 'Forge', bot: 'Bot', luar: 'Luar', 'terdeteksi saat start': 'Terdeteksi saat start' }
export const fmtLevel = (v: number | null | undefined): string => (v == null ? '—' : String(v))
