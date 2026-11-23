import type { ReactNode } from 'react'
import { TIMEFRAMES, type Account, type Health, type Tf } from '../api'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Search, Sigma, BellRing, Rewind, Settings, LogOut, Monitor, Moon, Sun, Map as MapIcon, Check, Timer, Leaf, Fullscreen, Shrink, SlidersHorizontal, BookOpen } from 'lucide-react'
import type { ChartType, ThemePref } from '../store'
import { ChartTypeFavs, ChartTypeMenu } from '../chart/ChartTypeMenu'
import { SnapshotMenu, type SnapshotInfo } from '../chart/SnapshotMenu'
import { IconButton } from './Button'

const DOT: Record<string, string> = {
  HEALTHY: 'var(--up)', DEGRADED: 'var(--warn)', RESTARTING: 'var(--warn)', STARTING: 'var(--text-subtle)',
  NEEDS_LOGIN: 'var(--down)', IDENTITY_MISMATCH: 'var(--down)', FAILED: 'var(--down)',
}
const THEME_ITEMS: [ThemePref, string, typeof Sun][] = [['system', 'Sistem', Monitor], ['dark', 'Gelap', Moon], ['light', 'Terang', Sun]]

/** Menu ⚙: tema, peta simbol, keluar. Keyboard: panah/Home/End, Esc menutup, klik di luar menutup. */
function SettingsMenu({ theme, onTheme, candleTimer, onCandleTimer, onOpenChartSettings, onOpenSymbolMap, onLogout, open, onOpen, eco }: {
  open: boolean; onOpen: (v: boolean) => void
  theme: ThemePref; onTheme: (t: ThemePref) => void; candleTimer: boolean; onCandleTimer: (on: boolean) => void
  onOpenChartSettings: () => void; onOpenSymbolMap: () => void; onLogout: () => void
  eco?: EcoMenu
}) {
  const setOpen = onOpen
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 46, right: 8 })
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {   // menu fixed (topbar overflow-x memotong anak absolut); dihitung tiap dibuka, juga dari menu klik kanan chart
    if (!open) return
    const b = btn.current?.getBoundingClientRect()
    if (b) setPos({ top: b.bottom + 4, right: Math.max(8, window.innerWidth - b.right) })
  }, [open])
  const items = () => Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    items()[0]?.focus()
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])
  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'Tab') setOpen(false)
  }
  const run = (fn: () => void) => () => { setOpen(false); fn() }
  return (
    <div className="menu-wrap" ref={wrap}>
      <IconButton ref={btn} aria-label="Pengaturan" aria-haspopup="menu" aria-expanded={open} icon={<Settings size={16} aria-hidden />}
                  className={open ? 'on' : ''} onClick={() => setOpen(!open)} />
      {open && (
        <div className="menu" role="menu" aria-label="Menu pengaturan" style={pos} onKeyDown={onMenuKey}>
          <div className="menu-title">Tema</div>
          {THEME_ITEMS.map(([id, label, Icon]) => (
            <button key={id} role="menuitemradio" aria-checked={theme === id} className="menu-item" onClick={() => onTheme(id)}>
              <Icon size={14} aria-hidden /><span className="grow">{label}</span>{theme === id && <Check size={14} aria-hidden />}
            </button>
          ))}
          <div className="menu-sep" role="separator" />
          <button role="menuitemcheckbox" aria-checked={candleTimer} className="menu-item" onClick={() => onCandleTimer(!candleTimer)}
                  title="Hitung mundur sampai bar tutup, di bawah label harga">
            <Timer size={14} aria-hidden /><span className="grow">Timer candle</span>{candleTimer && <Check size={14} aria-hidden />}
          </button>
          {eco && (
            <>
              <button role="menuitemcheckbox" aria-checked={eco.on} className="menu-item" onClick={() => eco.onToggle(!eco.on)}
                      title="Membuat Forge lebih ringan di laptop dengan RAM kecil">
                <Leaf size={14} aria-hidden /><span className="grow">Mode hemat untuk laptop ringan</span>{eco.on && <Check size={14} aria-hidden />}
              </button>
              <div className="menu-note muted">Gerakan layar dimatikan, maksimal 2 chart, dan harga diperbarui sedikit lebih jarang.{eco.restart ? ' Tutup lalu buka Forge lagi supaya jeda harga ikut berubah.' : ''}</div>
            </>
          )}
          <button role="menuitem" className="menu-item" onClick={run(onOpenChartSettings)} title="Warna, grid, skala, watermark, zona waktu">
            <SlidersHorizontal size={14} aria-hidden /><span className="grow">Pengaturan chart…</span>
          </button>
          <div className="menu-sep" role="separator" />
          <button role="menuitem" className="menu-item" onClick={run(onOpenSymbolMap)} title="Pengaturan → Simbol">
            <MapIcon size={14} aria-hidden /><span className="grow">Peta simbol</span>
          </button>
          <button role="menuitem" className="menu-item" onClick={run(onLogout)} title="Keluar">
            <LogOut size={14} aria-hidden /><span className="grow">Keluar</span>
          </button>
        </div>
      )}
    </div>
  )
}

/** Sakelar Mode hemat di menu ⚙ (hanya ada di aplikasi desktop). */
export interface EcoMenu { on: boolean; restart: boolean; onToggle: (on: boolean) => void }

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
  chartTypeFavs: ChartType[]
  onToggleChartTypeFav: (t: ChartType) => void
  snapshotInfo: () => SnapshotInfo | null
  onOpenIndicators: () => void
  onAlert: () => void
  replayOn: boolean
  onReplay: () => void
  onOpenSymbolMap: () => void
  onOpenJournal?: () => void
  onAttachSnapshot?: (blob: Blob) => void
  onOpenChartSettings: () => void
  theme: ThemePref
  onTheme: (t: ThemePref) => void
  candleTimer: boolean
  onCandleTimer: (on: boolean) => void
  onLogout: () => void
  settingsOpen: boolean
  onSettingsOpen: (v: boolean) => void
  focusOn: boolean
  onFocus: () => void
  layoutMenu?: ReactNode            // T13C-2
  gridPicker?: ReactNode            // T13A-2: pemilih grid multi-chart (disembunyikan di HP lewat CSS)
  eco?: EcoMenu                     // T16-2
}

export function Topbar(p: Props) {
  const h = p.health[p.accountId]
  const real = h?.trade_mode === 'real'
  return (
    <header className="topbar">
      <div className="brand"><img className="logo" src="/favicon.svg" alt="" width={20} height={20} /><span className="hide-m">Forge</span></div>
      <div className="tb-mid">
      {p.layoutMenu}
      <label className="acct" title="Akun aktif">
        <span className="dot" style={{ background: DOT[h?.state ?? 'STARTING'] }} />
        <span className={`badge ${real ? 'real' : 'demo'}`}>{real ? 'REAL' : 'DEMO'}</span>
        <select value={p.accountId} onChange={(e) => p.onAccount(e.target.value)} aria-label="Akun">
          {p.accounts.map((a) => <option key={a.id} value={a.id}>{a.broker} · {a.login}</option>)}
        </select>
      </label>
      <button className="btn btn--ghost btn--sm sym" onClick={p.onOpenSymbol} title="Cari simbol"><Search size={14} aria-hidden /> <b>{p.symbolLabel}</b></button>
      <div className="tfs seg-ctl" role="group" aria-label="Timeframe">
        {TIMEFRAMES.map((t) => (
          <button key={t} className={t === p.tf ? 'on' : ''} aria-pressed={t === p.tf} onClick={() => p.onTf(t)}>{t}</button>
        ))}
      </div>
      <ChartTypeMenu value={p.chartType} favorites={p.chartTypeFavs} onChange={p.onChartType} onToggleFav={p.onToggleChartTypeFav} />
      <ChartTypeFavs value={p.chartType} favorites={p.chartTypeFavs} onChange={p.onChartType} />
      <button className="btn btn--ghost btn--sm" onClick={p.onOpenIndicators} title="Indikator" aria-label="Indikator"><Sigma size={14} aria-hidden /><span className="hide-m"> Indikator</span></button>
      <button className="btn btn--ghost btn--sm" onClick={p.onAlert} title="Tambah alert harga (Alt+A)" aria-label="Alert"><BellRing size={14} aria-hidden /><span className="hide-m"> Alert</span></button>
      <button className={`btn btn--ghost btn--sm ${p.replayOn ? 'on' : ''}`} aria-pressed={p.replayOn} onClick={p.onReplay}
              title="Replay — putar ulang pasar bar demi bar (Shift+→ maju, Spasi play/pause)"><Rewind size={14} aria-hidden /><span className="hide-m"> Replay</span></button>
      {p.gridPicker}
      </div>
      <div className="tb-right">
      {p.onOpenJournal && <button className="btn btn--ghost btn--sm" onClick={p.onOpenJournal} title="Jurnal trading" aria-label="Jurnal"><BookOpen size={14} aria-hidden /><span className="hide-m"> Jurnal</span></button>}
      <SnapshotMenu info={p.snapshotInfo} onAttach={p.onAttachSnapshot} />
      <button className={`btn btn--ghost btn--sm ${p.focusOn ? 'on' : ''}`} aria-label={p.focusOn ? 'Keluar mode fokus' : 'Mode fokus layar penuh'} aria-pressed={p.focusOn}
              title={p.focusOn ? 'Keluar layar penuh (Esc / Shift+F)' : 'Layar penuh + fokus chart (Shift+F / F11)'} onClick={p.onFocus}>
        {p.focusOn ? <Shrink size={14} aria-hidden /> : <Fullscreen size={14} aria-hidden />}
        <span className="hide-m keep-d"> {p.focusOn ? 'Keluar' : 'Layar penuh'}</span>
      </button>
      <SettingsMenu open={p.settingsOpen} onOpen={p.onSettingsOpen} theme={p.theme} onTheme={p.onTheme} candleTimer={p.candleTimer} onCandleTimer={p.onCandleTimer} onOpenChartSettings={p.onOpenChartSettings} onOpenSymbolMap={p.onOpenSymbolMap} onLogout={p.onLogout} eco={p.eco} />
      </div>
    </header>
  )
}
