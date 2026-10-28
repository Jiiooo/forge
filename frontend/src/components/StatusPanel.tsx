import type { Account, Health } from '../api'
import { HealthBadge } from './HealthBadge'
import { isRealMode, missingKeys } from '../trading/realKeys'

export function StatusPanel({ accounts, health, onRetry, onAdd, onDelete, onAllowReal, onDisableReal }: {
  accounts: Account[]; health: Record<string, Health>; onRetry: (id: string) => void
  onAdd?: () => void; onDelete?: (a: Account) => void
  onAllowReal?: (a: Account) => void; onDisableReal?: (a: Account) => void   // T7A-5: kunci akun
}) {
  return (
    <section className="status" aria-label="Status akun">
      <table>
        <thead><tr><th>Akun</th><th>Server</th><th>Status</th><th>Umur tick</th><th>Restart</th>{onDelete && <th></th>}</tr></thead>
        <tbody>
          {accounts.map((a) => {
            const h = health[a.id]
            return (
              <tr key={a.id}>
                <td><b>{a.broker}</b> {a.login}</td>
                <td className="muted">{a.server}</td>
                <td>
                  <HealthBadge health={h} onRetry={() => onRetry(a.id)} />
                  {isRealMode(h?.trade_mode ?? a.trade_mode) && (
                    <div className="small real-keys" data-testid={`keys-${a.id}`}>
                      <b className="down">REAL</b>{' '}
                      {missingKeys(a.real_trading).length === 0 ? 'trading real diizinkan' : `terkunci: ${missingKeys(a.real_trading).join('; ')}`}
                      {onAllowReal && onDisableReal && (a.real_trading?.account_enabled
                        ? <button onClick={() => onDisableReal(a)}>Matikan trading real</button>
                        : <button className="danger" onClick={() => onAllowReal(a)}>Izinkan trading real</button>)}
                    </div>
                  )}
                </td>
                <td>{h?.last_tick_age_ms == null ? '—' : `${h.last_tick_age_ms} ms`}</td>
                <td>{h?.restarts ?? 0}</td>
                {onDelete && (
                  <td>
                    <button disabled={a.deletable === false} onClick={() => onDelete(a)}
                            title={a.deletable === false ? 'Minimal satu akun harus tersisa' : `Hapus akun ${a.id}`}>Hapus</button>
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {onAdd && <div className="row-actions"><button className="primary" onClick={onAdd}>Tambah akun</button></div>}
    </section>
  )
}
