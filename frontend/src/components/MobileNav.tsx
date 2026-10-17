export type MobileView = 'chart' | 'watch' | 'trade' | 'accounts'

const ITEMS: [MobileView, string, string][] = [
  ['chart', '📈', 'Chart'], ['watch', '☰', 'Watchlist'], ['trade', '⇅', 'Trade'], ['accounts', '◉', 'Akun'],
]

export function MobileNav({ view, onView }: { view: MobileView; onView: (v: MobileView) => void }) {
  return (
    <nav className="mnav" aria-label="Navigasi HP">
      {ITEMS.map(([id, icon, label]) => (
        <button key={id} className={view === id ? 'on' : ''} onClick={() => onView(id)}>
          <span>{icon}</span>{label}
        </button>
      ))}
    </nav>
  )
}
