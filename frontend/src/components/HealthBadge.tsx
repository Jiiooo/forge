import type { AccountState, Health } from '../api'

const LOOK: Record<AccountState, { label: string; color: string }> = {
  STARTING: { label: 'Memulai', color: 'var(--text-subtle)' },
  HEALTHY: { label: 'Terhubung', color: 'var(--up)' },
  DEGRADED: { label: 'Terganggu', color: 'var(--warn)' },
  RESTARTING: { label: 'Memulai ulang', color: 'var(--warn)' },
  IDENTITY_MISMATCH: { label: 'Akun tidak cocok', color: 'var(--down)' },
  NEEDS_LOGIN: { label: 'Perlu login', color: 'var(--down)' },
  FAILED: { label: 'Gagal', color: 'var(--down)' },
}

const NEEDS_RETRY: AccountState[] = ['FAILED', 'NEEDS_LOGIN', 'IDENTITY_MISMATCH']

export function HealthBadge({ health, onRetry }: { health: Health | undefined; onRetry?: () => void }) {
  if (!health) return <span className="badge" style={{ background: 'var(--text-subtle)' }}>Menunggu status…</span>
  const look = LOOK[health.state] ?? { label: health.state, color: 'var(--text-subtle)' }
  return (
    <span className="health">
      <span className="badge" data-state={health.state} style={{ background: look.color }}>{look.label}</span>
      {health.trade_mode === 'real' && <span className="badge" style={{ background: 'var(--down)' }}>REAL</span>}
      {health.trade_mode === 'demo' && <span className="badge" style={{ background: 'var(--accent)' }}>DEMO</span>}
      {health.state === 'HEALTHY' && !health.offset_known && (
        <span className="hint">zona waktu belum terdeteksi</span>
      )}
      {health.detail && <span className="hint" title={health.detail}>{health.detail}</span>}
      {NEEDS_RETRY.includes(health.state) && onRetry && (
        <button className="btn btn--primary btn--sm" onClick={onRetry}>Coba lagi</button>
      )}
    </span>
  )
}
