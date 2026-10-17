import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, live, setUnauthorizedHandler, type Account, type Health, type SymbolRow, type Tf, type TradeSettings } from './api'
import { Login } from './Login'
import { usePrefs } from './store'
import { IndicatorDialog } from './components/IndicatorDialog'
import { LeftToolbar } from './components/LeftToolbar'
import { LiveChart } from './components/LiveChart'
import { MobileNav, type MobileView } from './components/MobileNav'
import { StatusPanel } from './components/StatusPanel'
import { SymbolMap } from './components/SymbolMap'
import { SymbolSearch } from './components/SymbolSearch'
import { Topbar } from './components/Topbar'
import { Watchlist } from './components/Watchlist'
import { OrderPanel } from './trading/OrderPanel'
import { TradeTabs } from './trading/TradeTabs'
import { useTrading } from './trading/useTrading'
import './App.css'

export default function App() {
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking')

  useEffect(() => {
    setUnauthorizedHandler(() => { live.stop(); setAuth('out') })
    api.me().then(() => setAuth('in'), () => setAuth('out'))
  }, [])

  if (auth === 'checking') return <div className="splash">Memuat…</div>
  if (auth === 'out') return <Login onLoggedIn={() => setAuth('in')} />
  return <Main onLogout={() => { live.stop(); setAuth('out') }} />
}

type Dialog = 'symbol' | 'indicators' | 'symbolmap' | null

function Main({ onLogout }: { onLogout: () => void }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [health, setHealth] = useState<Record<string, Health>>({})
  const [prefs, updatePrefs] = usePrefs()
  const [rows, setRows] = useState<SymbolRow[]>([])
  const [watch, setWatch] = useState<string[]>([])
  const [dialog, setDialog] = useState<Dialog>(null)
  const [view, setView] = useState<MobileView>('chart')
  const [error, setError] = useState('')
  const [tradeSettings, setTradeSettings] = useState<TradeSettings | null>(null)

  useEffect(() => {
    live.start()
    const off = live.onHealth((h) => setHealth((prev) => ({ ...prev, [h.account_id]: h })))
    api.accounts().then((list) => {
      setAccounts(list)
      setHealth(Object.fromEntries(list.map((a) => [a.id, a.health])))
    }, (e: Error) => setError(e.message))
    return () => { off(); live.stop() }
  }, [])

  const accountId = accounts?.some((a) => a.id === prefs?.account) ? prefs!.account! : accounts?.[0]?.id ?? ''
  const ready = ['HEALTHY', 'DEGRADED'].includes(health[accountId]?.state ?? '')

  const loadSymbols = useCallback(() => {
    if (accountId && ready) api.symbols(accountId).then(setRows, (e: Error) => setError(e.message))
  }, [accountId, ready])
  useEffect(() => { setRows([]); loadSymbols() }, [loadSymbols])
  useEffect(() => { if (accountId) api.watchlist(accountId).then((w) => setWatch(w.symbols), () => setWatch([])) }, [accountId, ready])

  const [trading] = useTrading(ready ? accountId : '')
  useEffect(() => {
    setTradeSettings(null)
    if (accountId && ready) api.tradeSettings(accountId).then(setTradeSettings, () => {})
  }, [accountId, ready, health[accountId]?.trade_mode])
  const changeTradeSettings = (v: Partial<TradeSettings>) =>
    api.putTradeSettings(accountId, v).then(setTradeSettings, (e: Error) => setError(e.message))

  const byName = useMemo(() => new Map(rows.map((r) => [r.name, r])), [rows])
  const display = useCallback((b: string) => {
    const r = byName.get(b)
    return r?.map_status === 'confirmed' && r.canonical ? r.canonical : b
  }, [byName])
  const digits = useCallback((b: string) => byName.get(b)?.digits ?? (b.startsWith('XAU') ? 2 : 5), [byName])

  if (error && !accounts) return <div className="splash error">{error}</div>
  if (!accounts || !prefs) return <div className="splash">Memuat akun…</div>
  if (!accounts.length) {
    return <div className="splash">Belum ada akun. Salin backend/accounts.example.json menjadi backend/accounts.json (tanpa password).</div>
  }

  const per = prefs.perAccount[accountId] ?? { symbol: watch[0] ?? 'XAUUSD', tf: 'M15' as Tf }
  const setPer = (patch: Partial<typeof per>) =>
    updatePrefs((p) => ({ ...p, perAccount: { ...p.perAccount, [accountId]: { ...per, ...patch } } }))
  const changeWatch = (list: string[]) => { setWatch(list); api.putWatchlist(accountId, list).catch((e: Error) => setError(e.message)) }
  const account = accounts.find((a) => a.id === accountId)!
  const tradeMode = health[accountId]?.trade_mode ?? null
  const statusPanel = <StatusPanel accounts={accounts} health={health} onRetry={(id) => api.retry(id).catch(() => {})} />

  return (
    <div className={`app view-${view}`}>
      <Topbar
        accounts={accounts} health={health} accountId={accountId}
        onAccount={(id) => updatePrefs((p) => ({ ...p, account: id }))}
        symbolLabel={display(per.symbol)} onOpenSymbol={() => setDialog('symbol')}
        tf={per.tf} onTf={(tf) => setPer({ tf })}
        chartType={prefs.chartType} onChartType={(chartType) => updatePrefs((p) => ({ ...p, chartType }))}
        onOpenIndicators={() => setDialog('indicators')} onOpenSymbolMap={() => setDialog('symbolmap')}
        onLogout={() => api.logout().finally(onLogout)}
      />
      {error && <div className="banner" onClick={() => setError('')}>{error} ✕</div>}
      <div className="body">
        <LeftToolbar />
        <main className="center">
          <LiveChart accountId={accountId} symbol={per.symbol} digits={digits(per.symbol)} tf={per.tf}
                     chartType={prefs.chartType} indicators={prefs.indicators} health={health[accountId]}
                     positions={trading.positions} orders={trading.orders} canTrade={ready && tradeMode === 'demo'} />
          <TradeTabs accountId={accountId} state={trading} digits={digits} display={display}
                     canTrade={ready && tradeMode === 'demo'} tab={view === 'accounts' ? 'accounts' : undefined}
                     accountsPanel={statusPanel} />
        </main>
        <div className="side">
          <Watchlist accountId={accountId} symbols={watch} display={display} digits={digits}
                     available={rows.map((r) => r.name)} active={per.symbol}
                     onSelect={(symbol) => { setPer({ symbol }); setView('chart') }} onChange={changeWatch} />
          <OrderPanel accountId={accountId} symbol={per.symbol} label={display(per.symbol)} tradeMode={tradeMode}
                      ready={ready} commands={trading.commands} settings={tradeSettings} onSettings={changeTradeSettings} />
        </div>
      </div>
      <MobileNav view={view} onView={setView} />
      {dialog === 'symbol' && <SymbolSearch rows={rows} onPick={(symbol) => setPer({ symbol })} onClose={() => setDialog(null)} />}
      {dialog === 'indicators' && (
        <IndicatorDialog value={prefs.indicators} onChange={(indicators) => updatePrefs((p) => ({ ...p, indicators }))}
                         onClose={() => setDialog(null)} />
      )}
      {dialog === 'symbolmap' && (
        <SymbolMap accountId={accountId} label={`${account.broker} · ${account.login}`} onClose={() => setDialog(null)} onSaved={loadSymbols} />
      )}
    </div>
  )
}
