// Filter jurnal (T13B-3): satu baris, disimpan per perangkat (localStorage, aman bila diblokir).
import type { JournalFilter } from '../api'

export type Period = '7d' | '30d' | 'month' | 'year' | 'custom'
export interface JournalFilterState {
  accounts: string[]        // kosong = semua
  period: Period
  customFrom: string        // yyyy-mm-dd (zona perangkat)
  customTo: string
  symbol: string
  source: '' | 'manual' | 'bot' | 'lain'
  tag: string
  slWidened: boolean
  slToBe: boolean
}

export const DEFAULT_FILTER: JournalFilterState = { accounts: [], period: '30d', customFrom: '', customTo: '', symbol: '', source: '', tag: '', slWidened: false, slToBe: false }
const KEY = 'forge.journal.filter'

export function loadFilter(): JournalFilterState {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_FILTER, ...JSON.parse(raw) }
  } catch { /* diblokir atau rusak */ }
  return DEFAULT_FILTER
}
export function saveFilter(f: JournalFilterState): void {
  try { localStorage.setItem(KEY, JSON.stringify(f)) } catch { /* diblokir */ }
}

export const deviceTz = (): string => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }

/** Rentang UTC ms [from, to] menurut zona perangkat; null = tanpa batas. */
export function periodRange(f: JournalFilterState, now = new Date()): { from: number | null; to: number | null } {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const today = startOfDay(now)
  switch (f.period) {
    case '7d': return { from: today - 6 * 86_400_000, to: null }
    case '30d': return { from: today - 29 * 86_400_000, to: null }
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: null }
    case 'year': return { from: new Date(now.getFullYear(), 0, 1).getTime(), to: null }
    default: {
      const p = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null }
      const a = p(f.customFrom), b = p(f.customTo)
      return { from: a ? a.getTime() : null, to: b ? b.getTime() + 86_400_000 - 1 : null }
    }
  }
}

export function toApiFilter(f: JournalFilterState, now = new Date()): JournalFilter {
  const { from, to } = periodRange(f, now)
  return { accounts: f.accounts, from, to, symbol: f.symbol.trim(), source: f.source, tag: f.tag.trim(), slWidened: !!f.slWidened, slToBe: !!f.slToBe }
}

export const PERIOD_LABEL: Record<Period, string> = { '7d': '7 hari', '30d': '30 hari', month: 'Bulan ini', year: 'Tahun ini', custom: 'Kustom' }
