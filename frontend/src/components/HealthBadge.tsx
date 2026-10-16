import type { AccountState, Health } from '../api'

const LOOK: Record<AccountState, { label: string; color: string }> = {
  STARTING: { label: 'Memulai', color: '#787b86' },
  HEALTHY: { label: 'Terhubung', color: '#089981' },
  DEGRADED: { label: 'Terganggu', color: '#ff9800' },
  RESTARTING: { label: 'Memulai ulang', color: '#ff9800' },
  IDENTITY_MISMATCH: { label: 'Akun tidak cocok', color: '#f23645' },
  NEEDS_LOGIN: { label: 'Perlu login', color: '#f23645' },
  FAILED: { label: 'Gagal', color: '#f23645' },
}

const NEEDS_RETRY: AccountState[] = ['FAILED', 'NEEDS_LOGIN', 'IDENTITY_MISMATCH']

export function HealthBadge({ health, onRetry }: { health: Health | undefined; onRetry?: () => void }) {
  if (!health) return <span className="badge" style={{ background: '#787b86' }}>Menunggu status…</span>
  const look = LOOK[health.state] ?? { label: health.state, color: '#787b86' }
  return (
    <span className="health">
      <span className="badge" data-state={health.state} style={{ background: look.color }}>{look.label}</span>
      {health.trade_mode === 'real' && <span className="badge" style={{ background: '#f23645' }}>REAL</span>}
      {health.trade_mode === 'demo' && <span className="badge" style={{ background: '#2962ff' }}>DEMO</span>}
      {health.state === 'HEALTHY' && !health.offset_known && (
        <span className="hint">zona waktu belum terdeteksi</span>
      )}
      {health.detail && <span className="hint" title={health.detail}>{health.detail}</span>}
      {NEEDS_RETRY.includes(health.state) && onRetry && (
        <button className="retry" onClick={onRetry}>Coba lagi</button>
      )}
    </span>
  )
}
