import { CandlestickChart, List, ArrowUpDown, UserRound, BookOpen, type LucideIcon } from 'lucide-react'

export type MobileView = 'chart' | 'watch' | 'trade' | 'accounts'

const ITEMS: [MobileView, LucideIcon, string][] = [
  ['chart', CandlestickChart, 'Chart'], ['watch', List, 'Watchlist'], ['trade', ArrowUpDown, 'Trade'], ['accounts', UserRound, 'Akun'],
]

export function MobileNav({ view, onView, onJournal }: { view: MobileView; onView: (v: MobileView) => void; onJournal?: () => void }) {
  return (
    <nav className="mnav" aria-label="Navigasi HP">
      {ITEMS.map(([id, Icon, label]) => (
        <button key={id} className={view === id ? 'on' : ''} aria-current={view === id ? 'page' : undefined} onClick={() => onView(id)}>
          <Icon size={20} aria-hidden />{label}
        </button>
      ))}
      {onJournal && <button onClick={onJournal}><BookOpen size={20} aria-hidden />Jurnal</button>}
    </nav>
  )
}
