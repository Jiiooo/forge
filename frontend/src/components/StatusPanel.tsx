import type { Account, Health } from '../api'
import { HealthBadge } from './HealthBadge'

export function StatusPanel({ accounts, health, onRetry }: {
  accounts: Account[]; health: Record<string, Health>; onRetry: (id: string) => void
}) {
  return (
    <section className="status" aria-label="Status akun">
      <table>
        <thead><tr><th>Akun</th><th>Server</th><th>Status</th><th>Umur tick</th><th>Restart</th></tr></thead>
        <tbody>
          {accounts.map((a) => {
            const h = health[a.id]
            return (
              <tr key={a.id}>
                <td><b>{a.broker}</b> {a.login}</td>
                <td className="muted">{a.server}</td>
                <td><HealthBadge health={h} onRetry={() => onRetry(a.id)} /></td>
                <td>{h?.last_tick_age_ms == null ? '—' : `${h.last_tick_age_ms} ms`}</td>
                <td>{h?.restarts ?? 0}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
