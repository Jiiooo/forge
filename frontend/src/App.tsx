import { useEffect, useState } from 'react'
import { API_BASE, getAccounts, live, retryAccount, type Account, type Health } from './api'
import { HealthBadge } from './HealthBadge'
import { LiveChart } from './LiveChart'
import './App.css'

export default function App() {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [health, setHealth] = useState<Record<string, Health>>({})
  const [error, setError] = useState('')

  useEffect(() => {
    getAccounts()
      .then((list) => {
        setAccounts(list)
        setHealth(Object.fromEntries(list.map((a) => [a.id, a.health])))
      })
      .catch(() => setError(`Backend tidak terjangkau di ${API_BASE}. Jalankan: cd backend && .venv\\Scripts\\python -m tradedesk.api`))
    return live.onHealth((h) => setHealth((prev) => ({ ...prev, [h.account_id]: h })))
  }, [])

  return (
    <div className="app">
      <header>
        <b>TradeDesk</b> <span className="muted">Tahap 1a · spike multi-terminal · tanpa order</span>
      </header>
      {error && <div className="error big">{error}</div>}
      {accounts && accounts.length === 0 && (
        <div className="error big">Belum ada akun. Salin backend/accounts.example.json menjadi backend/accounts.json lalu isi path terminal demo Anda (tanpa password).</div>
      )}
      <main className="grid">
        {accounts?.slice(0, 2).map((a) => (
          <section key={a.id} className="pane">
            <div className="pane-head">
              <b>{a.broker}</b> <span className="muted">{a.login} @ {a.server}</span>
              <HealthBadge health={health[a.id]} onRetry={() => retryAccount(a.id)} />
            </div>
            <LiveChart accountId={a.id} health={health[a.id]} />
          </section>
        ))}
      </main>
    </div>
  )
}
