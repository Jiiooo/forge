import { TIMEFRAMES, type Account, type Health, type Tf } from '../api'
import { CHART_TYPES, type ChartType } from '../store'

const DOT: Record<string, string> = {
  HEALTHY: '#089981', DEGRADED: '#ff9800', RESTARTING: '#ff9800', STARTING: '#787b86',
  NEEDS_LOGIN: '#f23645', IDENTITY_MISMATCH: '#f23645', FAILED: '#f23645',
}

interface Props {
  accounts: Account[]
  health: Record<string, Health>
  accountId: string
  onAccount: (id: string) => void
  symbolLabel: string
  onOpenSymbol: () => void
  tf: Tf
  onTf: (tf: Tf) => void
  chartType: ChartType
  onChartType: (t: ChartType) => void
  onOpenIndicators: () => void
  onAlert: () => void
  replayOn: boolean
  onReplay: () => void
  onOpenSymbolMap: () => void
  onLogout: () => void
}

export function Topbar(p: Props) {
  const h = p.health[p.accountId]
  const real = h?.trade_mode === 'real'
  return (
    <header className="topbar">
      <div className="brand"><span className="logo">◆</span><span className="hide-m">TradeDesk</span></div>
      <label className="acct" title="Akun aktif">
        <span className="dot" style={{ background: DOT[h?.state ?? 'STARTING'] }} />
        <span className={`badge ${real ? 'real' : 'demo'}`}>{real ? 'REAL' : 'DEMO'}</span>
        <select value={p.accountId} onChange={(e) => p.onAccount(e.target.value)} aria-label="Akun">
          {p.accounts.map((a) => <option key={a.id} value={a.id}>{a.broker} · {a.login}</option>)}
        </select>
      </label>
      <button className="tb sym" onClick={p.onOpenSymbol} title="Cari simbol">🔍 <b>{p.symbolLabel}</b></button>
      <div className="tfs" role="group" aria-label="Timeframe">
        {TIMEFRAMES.map((t) => (
          <button key={t} className={`tb ${t === p.tf ? 'on' : ''}`} onClick={() => p.onTf(t)}>{t}</button>
        ))}
      </div>
      <select className="ctype" value={p.chartType} onChange={(e) => p.onChartType(e.target.value as ChartType)} aria-label="Tipe chart">
        {CHART_TYPES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <button className="tb" onClick={p.onOpenIndicators}>ƒ<span className="hide-m"> Indikator</span></button>
      <button className="tb" onClick={p.onAlert} title="Tambah alert harga (Alt+A)">⏰<span className="hide-m"> Alert</span></button>
      <button className={`tb ${p.replayOn ? 'on' : ''}`} aria-pressed={p.replayOn} onClick={p.onReplay}
              title="Replay — putar ulang pasar bar demi bar (Shift+→ maju, Spasi play/pause)">⏪<span className="hide-m"> Replay</span></button>
      <div className="grow" />
      <button className="tb hide-m" onClick={p.onOpenSymbolMap} title="Pengaturan → Simbol">⚙ Simbol</button>
      <button className="tb" onClick={p.onLogout} title="Keluar">⎋<span className="hide-m"> Keluar</span></button>
    </header>
  )
}
