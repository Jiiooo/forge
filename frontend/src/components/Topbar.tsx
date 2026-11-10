import { TIMEFRAMES, type Account, type Health, type Tf } from '../api'
import { Search, Sigma, BellRing, Rewind, Settings, LogOut, Monitor, Moon, Sun } from 'lucide-react'
import { CHART_TYPES, THEME_PREFS, type ChartType, type ThemePref } from '../store'
import { IconButton } from './Button'

const DOT: Record<string, string> = {
  HEALTHY: 'var(--up)', DEGRADED: 'var(--warn)', RESTARTING: 'var(--warn)', STARTING: 'var(--text-subtle)',
  NEEDS_LOGIN: 'var(--down)', IDENTITY_MISMATCH: 'var(--down)', FAILED: 'var(--down)',
}
const THEME_LABEL: Record<ThemePref, string> = { system: 'Tema: ikuti sistem', dark: 'Tema: gelap', light: 'Tema: terang' }
const THEME_ICON: Record<ThemePref, typeof Sun> = { system: Monitor, dark: Moon, light: Sun }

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
  theme: ThemePref
  onTheme: (t: ThemePref) => void
  onLogout: () => void
}

export function Topbar(p: Props) {
  const h = p.health[p.accountId]
  const real = h?.trade_mode === 'real'
  const ThemeIcon = THEME_ICON[p.theme]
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
      <button className="tb sym" onClick={p.onOpenSymbol} title="Cari simbol"><Search size={14} aria-hidden /> <b>{p.symbolLabel}</b></button>
      <div className="tfs" role="group" aria-label="Timeframe">
        {TIMEFRAMES.map((t) => (
          <button key={t} className={`tb ${t === p.tf ? 'on' : ''}`} onClick={() => p.onTf(t)}>{t}</button>
        ))}
      </div>
      <select className="ctype" value={p.chartType} onChange={(e) => p.onChartType(e.target.value as ChartType)} aria-label="Tipe chart">
        {CHART_TYPES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <button className="tb" onClick={p.onOpenIndicators}><Sigma size={14} aria-hidden /><span className="hide-m"> Indikator</span></button>
      <button className="tb" onClick={p.onAlert} title="Tambah alert harga (Alt+A)"><BellRing size={14} aria-hidden /><span className="hide-m"> Alert</span></button>
      <button className={`tb ${p.replayOn ? 'on' : ''}`} aria-pressed={p.replayOn} onClick={p.onReplay}
              title="Replay — putar ulang pasar bar demi bar (Shift+→ maju, Spasi play/pause)"><Rewind size={14} aria-hidden /><span className="hide-m"> Replay</span></button>
      <div className="grow" />
      <IconButton aria-label={THEME_LABEL[p.theme]} icon={<ThemeIcon size={16} aria-hidden />}
                  onClick={() => p.onTheme(THEME_PREFS[(THEME_PREFS.indexOf(p.theme) + 1) % THEME_PREFS.length])} />
      <button className="tb hide-m" onClick={p.onOpenSymbolMap} title="Pengaturan → Simbol"><Settings size={14} aria-hidden /> Simbol</button>
      <button className="tb" onClick={p.onLogout} title="Keluar"><LogOut size={14} aria-hidden /><span className="hide-m"> Keluar</span></button>
    </header>
  )
}
