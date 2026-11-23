import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { effectiveTfFavorites, toggleTfFavorite } from './components/TfPicker'
import { isCustomTf } from './timeframes'
import { api, live, setUnauthorizedHandler, type Account, type Health, type SymbolRow, type Tf, type TradeSettings } from './api'
import { Login } from './Login'
import { usePrefs, DEFAULT_PREFS, type UiPrefs } from './store'
import { useLayout } from './layout/useLayout'
import { useActiveSlot } from './layout/useActiveSlot'
import { syncState } from './layout/syncBus'
import { GRID_CELLS, overlayPrefs, setGrid, splitUpdate, type ChartSlot, type GridKind, type LayoutSync } from './layout/layoutDoc'
import { ChartGrid, GridPicker } from './layout/ChartGrid'
import { LayoutMenu, LayoutConflictBanner } from './layout/LayoutMenu'
import { PaneData } from './layout/PaneData'
import { useSlotHotkeys } from './layout/useSlotHotkeys'
import { useApplyTheme, useResolvedTheme } from './theme'
import { MobileNav, type MobileView } from './components/MobileNav'
import { StatusPanel } from './components/StatusPanel'
import { EmptyAccounts } from './accounts/EmptyAccounts'
import { isRealMode, tradeUnlocked } from './trading/realKeys'
import { SymbolSearch } from './components/SymbolSearch'
import { Topbar } from './components/Topbar'
import { Watchlist } from './components/Watchlist'
import { TradeSettingsForm } from './trading/TradeSettingsForm'
import { OrderPanel } from './trading/OrderPanel'
import { TradeTabs } from './trading/TradeTabs'
import { Pencil, X } from 'lucide-react'
import { Splitter } from './components/Splitter'
import { DialogSizeContext, usePanelSize } from './layout/usePanelSize'
import { LAYOUT_LIMITS, type LayoutPrefs } from './store'
import type { Chart } from 'klinecharts'
import { toggleFavorite } from './chart/chartTypes'
import { toolById, type CursorMode } from './drawing/catalog'
import { DrawingToolbar, type Hidden } from './drawing/DrawingToolbar'
import { FloatingProps } from './drawing/FloatingProps'
import { FavBar } from './drawing/FavBar'
import { ObjectTree } from './drawing/ObjectTree'
import { PositionOrder } from './drawing/PositionOrder'
import { POSITION_TOOLS } from './drawing/positionDraft'
import { useDrawings } from './drawing/useDrawings'
import { DEFAULT_DRAWING, type DrawingPrefs } from './store'
import { useTrading } from './trading/useTrading'
import { scriptIdOf } from './pine/scripts'
import type { IndicatorInstance } from './indicators/mt5/types'
import { AlertLines } from './alerts/AlertChartLines'
import { useAlerts } from './alerts/useAlerts'
import type { AlertLine } from './alerts/alertLines'
import { ApiError } from './api'
import { KillSwitch } from './bots/KillSwitch'
import { ReplayBar } from './replay/ReplayBar'
import { ReplayLines } from './replay/ReplayLines'
import { DraftLines, type DraftKind, type DraftLine } from './trading/DraftLines'
import { useReplay } from './replay/useReplay'
import { ChartMenu } from './chart/ChartMenu'
import { resetChartView } from './chart/chartMenuLogic'
import type { ChartSettings } from './chart/chartSettings'
import { useFocusMode } from './layout/useFocusMode'
import type { OrderPrefill } from './trading/OrderPanel'
import { openInChartPrefs } from './journal/openChart'
import type { JournalTrade } from './api'
import { Button } from './components/Button'
import { Modal } from './components/Modal'
import { ReplayTradeMarks } from './replay/ReplayTradeMarks'
import { startMs, tfForDuration, type TradeDeal, type SltpRow } from './replay/replayTrade'
import { AddAccountDialog } from './accounts/AddAccountDialog'
import { lazyView } from './lazyView'
import { ECO_MAX_CHARTS, useEco } from './eco/useEco'
import { EcoOffer } from './eco/EcoOffer'
import './App.css'

// T16-2: layar yang jarang dibuka dimuat saat pertama dipakai (potongan kode terpisah).
const DeleteAccountDialog = lazyView(() => import('./accounts/DeleteAccountDialog').then((m) => ({ default: m.DeleteAccountDialog })))
const RealTradingDialog = lazyView(() => import('./accounts/RealTradingDialog').then((m) => ({ default: m.RealTradingDialog })))
const SymbolMap = lazyView(() => import('./components/SymbolMap').then((m) => ({ default: m.SymbolMap })))
const IndicatorDialog = lazyView(() => import('./components/IndicatorDialog').then((m) => ({ default: m.IndicatorDialog })))
const AlertDialog = lazyView(() => import('./alerts/AlertDialog').then((m) => ({ default: m.AlertDialog })))
const DrawingAlertDialog = lazyView(() => import('./alerts/DrawingAlertDialog').then((m) => ({ default: m.DrawingAlertDialog })))
const JournalTab = lazyView(() => import('./replay/JournalTab').then((m) => ({ default: m.JournalTab })))
const BotsTab = lazyView(() => import('./bots/BotsTab').then((m) => ({ default: m.BotsTab })))
const ChartSettingsDialog = lazyView(() => import('./chart/ChartSettingsDialog').then((m) => ({ default: m.ChartSettingsDialog })))
const JournalPage = lazyView(() => import('./journal/JournalPage').then((m) => ({ default: m.JournalPage })))
const AttachDialog = lazyView(() => import('./journal/AttachDialog').then((m) => ({ default: m.AttachDialog })))
const AlertsTab = lazyView(() => import('./alerts/AlertsTab').then((m) => ({ default: m.AlertsTab })))
const NotifyPanel = lazyView(() => import('./alerts/AlertsTab').then((m) => ({ default: m.NotifyPanel })))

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

type Dialog = 'symbol' | 'indicators' | 'symbolmap' | 'alert' | 'drawingalert' | null

function Main({ onLogout }: { onLogout: () => void }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [health, setHealth] = useState<Record<string, Health>>({})
  const [rawPrefs, updateRaw] = usePrefs()
  const layout = useLayout(rawPrefs, updateRaw)
  const { activeSlotId, setActiveSlotId } = useActiveSlot(layout)   // T13A-1: slot aktif per perangkat; semua konsumen membaca slot ini
  // T13C-1: data chart (akun, simbol/TF, tipe, indikator, pengaturan, ukuran panel) berasal dari layout aktif di server;
  // `prefs` di bawah adalah tampilan prefs global yang ditimpa slot aktif, jadi konsumen lama tidak berubah.
  const rawRef = useRef(rawPrefs)
  rawRef.current = rawPrefs
  const [draft, setDraft] = useState<{ accountId: string; symbol: string; lines: DraftLine[] } | null>(null)   // T14A-3
  const [draftMove, setDraftMove] = useState<{ nonce: number; kind: DraftKind; price: number } | null>(null)
  const activeRef = useRef(activeSlotId)
  activeRef.current = activeSlotId
  const prefs = useMemo(
    () => (!rawPrefs ? null : layout.failed ? rawPrefs : layout.doc ? overlayPrefs(rawPrefs, layout.doc, activeSlotId) : null),
    [rawPrefs, layout.doc, layout.failed, activeSlotId])
  const { update: updateLayout, getDoc, failed: layoutFailed } = layout
  // T13A-3: simbol tiap akun (untuk sinkron simbol); belum termuat = dianggap ada
  const symSets = useRef<Record<string, Set<string>>>({})
  const hasSym = useCallback((acc: string | undefined, sym: string) => { const s = acc ? symSets.current[acc] : undefined; return !s || s.has(sym) }, [])
  const updatePrefs = useCallback((f: (p: UiPrefs) => UiPrefs) => {
    if (layoutFailed) { updateRaw(f); return }
    updateLayout((d) => splitUpdate(rawRef.current ?? DEFAULT_PREFS, d, f, activeRef.current, hasSym).doc)
    updateRaw((r) => { const d = getDoc(); return d ? splitUpdate(r, d, f, activeRef.current).prefs : r })
  }, [layoutFailed, updateLayout, updateRaw, getDoc, hasSym])
  useApplyTheme(prefs?.theme ?? DEFAULT_PREFS.theme)
  const { eco, setOn: setEcoOn, dismissOffer: dismissEcoOffer } = useEco(true)   // T16-2: Mode hemat
  const ecoOn = eco.available && eco.on
  const [rows, setRows] = useState<SymbolRow[]>([])
  const [watch, setWatch] = useState<string[]>([])
  const [dialog, setDialog] = useState<Dialog>(null)
  const [alertInst, setAlertInst] = useState<IndicatorInstance | null>(null)   // T8B-1: alert dari instance di chart
  const [view, setView] = useState<MobileView>('chart')
  const [sideTab, setSideTab] = useState<'watch' | 'bot'>('watch')
  const [error, setError] = useState('')
  const [tradeSettings, setTradeSettings] = useState<TradeSettings | null>(null)
  const [chart, setChart] = useState<Chart | null>(null)
  const [cursor, setCursor] = useState<CursorMode>('cross')
  const [lockAll, setLockAll] = useState(false)
  const [hidden, setHidden] = useState<Hidden>({ drawings: false, indicators: false, positions: false })
  const [drawer, setDrawer] = useState(false)   // HP: laci alat gambar
  const [accountDlg, setAccountDlg] = useState<'add' | Account | null>(null)
  const [realDlg, setRealDlg] = useState<Account | null>(null)
  const [chartMenu, setChartMenu] = useState<{ x: number; y: number; price: number } | null>(null)   // T10-1
  const [flashKey, setFlashKey] = useState('')
  const selectSlot = useCallback((id: string) => { setChart(null); setActiveSlotId(id) }, [setActiveSlotId])
  const [orderPrefill, setOrderPrefill] = useState<OrderPrefill | null>(null)
  const [alertPrice, setAlertPrice] = useState<number | undefined>(undefined)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [chartDlg, setChartDlg] = useState(false)                          // T10-2: dialog Pengaturan chart
  const [chartPreview, setChartPreview] = useState<ChartSettings | null>(null)   // pratinjau selama dialog terbuka
  const resolvedTheme = useResolvedTheme()
  const [journalOpen, setJournalOpen] = useState(false)               // T13B-3: halaman Jurnal (overlay penuh)
  const [attachBlob, setAttachBlob] = useState<Blob | null>(null)     // T13B-3: snapshot menunggu dipilihkan trade
  const [scrollTo, setScrollTo] = useState<number | null>(null)       // T13B-3: "Buka di chart" → waktu buka trade
  useEffect(() => {
    if (!chart || scrollTo == null) return
    const ms = scrollTo
    const tm = window.setTimeout(() => { try { chart.scrollToTimestamp(ms) } catch { /* chart dibongkar */ } setScrollTo(null) }, 800)
    return () => window.clearTimeout(tm)
  }, [chart, scrollTo])
  const [quote, setQuote] = useState<{ bid: number; ask: number } | null>(null)
  const reloadAccounts = () => { api.accounts().then(setAccounts, (e: Error) => setError(e.message)) }

  useEffect(() => {
    live.start()
    const off = live.onHealth((h) => setHealth((prev) => ({ ...prev, [h.account_id]: h })))
    const load = () => api.accounts().then((list) => {
      setAccounts(list)
      setHealth(Object.fromEntries(list.map((a) => [a.id, a.health])))
    }, (e: Error) => setError(e.message))
    load()
    const offAcc = live.onAccountsChanged(load)   // T7A-3: akun ditambah/dihapus dari tab/perangkat mana pun
    return () => { off(); offAcc(); live.stop() }
  }, [])

  const accountId = accounts?.some((a) => a.id === prefs?.account) ? prefs!.account! : accounts?.[0]?.id ?? ''
  const ready = ['HEALTHY', 'DEGRADED'].includes(health[accountId]?.state ?? '')

  const quoteSymbol = prefs?.perAccount[accountId]?.symbol ?? watch[0] ?? 'XAUUSD'
  useEffect(() => {   // bid/ask untuk menu chart (D2); dikosongkan saat akun/simbol berganti
    setQuote(null)
    if (!accountId || !ready) return
    return live.subscribeQuotes(accountId, quoteSymbol, (q) => setQuote({ bid: q.bid, ask: q.ask }))
  }, [accountId, quoteSymbol, ready])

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

  // lapisan gambar (Tahap 3): hook dipanggil sebelum return awal agar urutan hook tetap
  const perNow = prefs?.perAccount[accountId] ?? { symbol: watch[0] ?? 'XAUUSD', tf: 'M15' as Tf }
  const dprefs: DrawingPrefs = prefs?.drawing ?? DEFAULT_DRAWING
  const replay = useReplay(accountId, perNow.symbol, perNow.tf)
  const replaying = replay.mode !== 'off'
  // T14B-2: "Replay trade ini". Alur: konfirmasi (bila replay aktif) → set akun/simbol/TF → effect menunggu prefs berlaku → startAt.
  const [rtConfirm, setRtConfirm] = useState<JournalTrade | null>(null)
  const [rtReq, setRtReq] = useState<{ trade: JournalTrade; tf: Tf; start: number } | null>(null)
  const [rtMarks, setRtMarks] = useState<{ trade: JournalTrade; tf: Tf; deals: TradeDeal[]; sltp: SltpRow[] } | null>(null)
  const [rtMsg, setRtMsg] = useState('')
  const launchReplayTrade = (t: JournalTrade) => {
    if (!t.symbol || !t.open_ms) return
    const sym = t.symbol, open = t.open_ms
    const tf = tfForDuration((t.close_ms ?? Date.now()) - open)
    setRtConfirm(null); setRtMsg(''); setRtMarks(null)
    setRtReq({ trade: t, tf, start: startMs(open, tf) })
    updatePrefs((p) => {
      const n = openInChartPrefs(p, t.account_id, sym)
      return { ...n, perAccount: { ...n.perAccount, [t.account_id]: { ...n.perAccount[t.account_id], tf } } }
    })
    setJournalOpen(false); setView('chart')
  }
  const askReplayTrade = (t: JournalTrade) => { if (replay.mode !== 'off') setRtConfirm(t); else launchReplayTrade(t) }
  useEffect(() => {
    if (!rtReq) return
    const { trade, tf, start } = rtReq
    if (accountId !== trade.account_id || perNow.symbol !== trade.symbol || perNow.tf !== tf) return
    setRtReq(null)
    replay.pickBar(start)
    setRtMsg(`Replay trade #${trade.position_id}: mulai 100 bar sebelum entry (${tf}). Jika bar sebelum itu tak tersedia, replay mulai dari bar tertua.`)
    Promise.all([
      api.journal.deals(trade.account_id, trade.position_id, trade.seq),
      api.journal.sltp(trade.account_id, trade.position_id, trade.seq).catch(() => ({ changes: [] as SltpRow[] })),
    ]).then(
      ([r, h]) => setRtMarks({ trade, tf, deals: r.deals, sltp: h.changes }), (e: Error) => setRtMsg(`Penanda trade tidak termuat: ${e.message}`))
  }, [rtReq, accountId, perNow.symbol, perNow.tf])   // eslint-disable-line react-hooks/exhaustive-deps
  const prevRtMode = useRef(replay.mode)
  useEffect(() => {   // penanda hilang saat replay ditutup
    if (prevRtMode.current === 'play' && replay.mode === 'off') { setRtMarks(null); setRtMsg('') }
    prevRtMode.current = replay.mode
  }, [replay.mode])
  const alerts = useAlerts(accountId, display, digits)
  useEffect(() => {   // Alt+A = tambah alert (bebas dari shortcut alat gambar)
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setAlertPrice(undefined); setDialog('alert') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const drawings = useDrawings(chart, accountId, perNow.symbol, perNow.tf, digits(perNow.symbol),
                               health[accountId]?.offset_known ?? false, {
    cursor, magnet: dprefs.magnet, stay: dprefs.stay, lockAll, hidden: hidden.drawings,
    style: { color: dprefs.color, width: dprefs.width, dashed: false },
  })
  const drawCancelRef = useRef(drawings.cancel)
  drawCancelRef.current = drawings.cancel
  const drawActiveRef = useRef(!!drawings.activeTool)
  drawActiveRef.current = !!drawings.activeTool
  const prevActive = useRef(activeSlotId)
  useEffect(() => {   // T13A-2: slot aktif berganti saat menggambar → gambar belum selesai dibatalkan
    if (prevActive.current !== activeSlotId && drawActiveRef.current) drawCancelRef.current()
    prevActive.current = activeSlotId
  }, [activeSlotId])
  useEffect(() => {   // T13C-2: Ctrl+S menyimpan layout (mencegah dialog simpan browser)
    if (layoutFailed) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); void layout.saveNow() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [layoutFailed, layout.saveNow])
  useSlotHotkeys(layout.doc?.slots.map((x) => x.id) ?? [], activeSlotId, selectSlot)   // Alt+1..4
  // HP: laci tertutup begitu alat dipilih agar chart bisa diklik
  useEffect(() => { if (drawings.activeTool) setDrawer(false) }, [drawings.activeTool])
  const focusMode = useFocusMode(!!drawings.activeTool || !!chartMenu)
  useEffect(() => { setChartMenu(null) }, [accountId, perNow.symbol, perNow.tf])   // D9
  useEffect(() => {   // Alt+R = reset tampilan chart
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'r') { e.preventDefault(); resetChartView(chart) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chart])
  const setDrawingPrefs = (patch: Partial<DrawingPrefs>) => updatePrefs((p) => ({ ...p, drawing: { ...p.drawing, ...patch } }))


  // tata letak (T9-3): ukuran dari prefs.layout, dikunci ulang ke batas dinamis tiap render
  const layoutStore = useMemo(() => ({
    layout: prefs?.layout,
    update: (f: (l: LayoutPrefs) => LayoutPrefs) => updatePrefs((p) => ({ ...p, layout: f(p.layout ?? {}) })),
  }), [prefs?.layout, updatePrefs])
  const vp = useViewport()
  const mid = vp.w < 1280
  const L = LAYOUT_LIMITS
  const sideP = usePanelSize('sideW', mid ? 260 : L.sideW.def, L.sideW.min, Math.min(L.sideW.max, Math.max(L.sideW.min, vp.w * 0.45)), layoutStore, 'sideCollapsed')
  const bodyH = Math.max(0, vp.h - 46 - 40)   // kira-kira tinggi .body (topbar + kolom aksi)
  const bottomP = usePanelSize('bottomH', mid ? 200 : L.bottomH.def, L.bottomH.min, Math.max(L.bottomH.min, bodyH * 0.7), layoutStore, 'bottomCollapsed')
  const sideRef = useRef<HTMLDivElement>(null)
  const [sideH, setSideH] = useState(600)
  useEffect(() => {
    const el = sideRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setSideH(el.clientHeight || 600))
    ro.observe(el)
    return () => ro.disconnect()
  })
  const splitMin = Math.min(0.5, 120 / Math.max(sideH, 1)), splitMax = Math.max(splitMin, (sideH - 160) / Math.max(sideH, 1))
  const splitP = usePanelSize('splitRatio', L.splitRatio.def, splitMin, splitMax, layoutStore, 'orderCollapsed')
  const dialogCtx = useMemo(() => ({
    size: prefs?.layout?.dialog,
    set: (dialog: { w: number; h: number }) => updatePrefs((p) => ({ ...p, layout: { ...(p.layout ?? {}), dialog } })),
  }), [prefs?.layout?.dialog, updatePrefs])

  // Efek sinkron grid: HARUS sebelum return awal di bawah (urutan hook tetap; sebelumnya React error #310 → layar kosong)
  const syncDoc = layout.doc
  const syncCfg = syncDoc?.sync
  const syncGrid: GridKind = syncDoc?.grid ?? '1'
  useEffect(() => {
    syncState.crosshair = !!syncCfg?.crosshair && syncGrid !== '1'
    syncState.time = !!syncCfg?.time && syncGrid !== '1'
    syncState.replaying = replaying
  }, [syncCfg?.crosshair, syncCfg?.time, syncGrid, replaying])
  useEffect(() => {   // Mode hemat: maksimal 2 chart (slot lain diparkir, kembali saat Mode hemat dimatikan lalu grid dipilih lagi)
    if (!ecoOn || layoutFailed || !layout.doc || GRID_CELLS[layout.doc.grid] <= ECO_MAX_CHARTS) return
    const r = setGrid(getDoc() ?? layout.doc, '2v', activeRef.current)
    updateLayout(() => r.doc)
    if (r.activeId !== activeRef.current) selectSlot(r.activeId)
  }, [ecoOn, layoutFailed, layout.doc?.grid])   // eslint-disable-line react-hooks/exhaustive-deps
  const syncAccKey = (syncDoc?.slots ?? []).map((s) => s.account ?? '').join('|')
  useEffect(() => {
    if (!syncCfg?.symbol || !accounts?.length) return
    for (const id of new Set((syncDoc?.slots ?? []).map((s) => accounts.find((a) => a.id === s.account)?.id ?? accounts[0].id))) {
      if (symSets.current[id] || !health[id] || (health[id].state !== 'HEALTHY' && health[id].state !== 'DEGRADED')) continue
      api.symbols(id).then((r) => { symSets.current[id] = new Set(r.map((x) => x.name)) }, () => {})
    }
  }, [syncCfg?.symbol, syncAccKey, health, accounts])   // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !accounts) return <div className="splash error">{error}</div>
  if (!accounts || !prefs) return <div className="splash">Memuat akun…</div>
  if (!accounts.length) {
    return <EmptyAccounts onAdded={reloadAccounts} />
  }

  const per = prefs.perAccount[accountId] ?? { symbol: watch[0] ?? 'XAUUSD', tf: 'M15' as Tf }
  const setPer = (patch: Partial<typeof per>) =>
    updatePrefs((p) => ({ ...p, perAccount: { ...p.perAccount, [accountId]: { ...per, ...patch } } }))
  const changeWatch = (list: string[]) => { setWatch(list); api.putWatchlist(accountId, list).catch((e: Error) => setError(e.message)) }
  const account = accounts.find((a) => a.id === accountId)!
  const tradeMode = health[accountId]?.trade_mode ?? null
  const realKeys = account.real_trading ?? null
  const unlocked = tradeUnlocked(tradeMode, realKeys)
  const moveAlert = async (line: AlertLine, price: number): Promise<string | null> => {
    try {
      await api.alerts.update(line.id, { version: line.version, price })
      alerts.reload()
      return null
    } catch (e) {
      alerts.reload()
      return e instanceof ApiError && e.status === 409 ? 'Alert sudah diubah di perangkat lain — dimuat ulang' : (e as Error).message
    }
  }
  const statusPanel = (
    <>
      <StatusPanel accounts={accounts} health={health} onRetry={(id) => api.retry(id).catch(() => {})}
                   onAdd={() => setAccountDlg('add')} onDelete={(a) => setAccountDlg(a)}
                   onAllowReal={(a) => setRealDlg(a)}
                   onDisableReal={(a) => api.setRealTrading(a.id, false).then(reloadAccounts, (e: Error) => setError(e.message))} />
      {realDlg && <RealTradingDialog account={realDlg} onClose={() => setRealDlg(null)} onDone={reloadAccounts} />}
      {accountDlg === 'add' && <AddAccountDialog onClose={() => setAccountDlg(null)} onAdded={() => {}} />}
      {accountDlg && accountDlg !== 'add' && <DeleteAccountDialog account={accountDlg} onClose={() => setAccountDlg(null)} onDeleted={() => {}} />}
      {accountId && <TradeSettingsForm accountId={accountId} />}
    </>
  )

  const doc = layout.doc
  const sync = doc?.sync
  const gridKind: GridKind = doc?.grid ?? '1'
  const gridSlots: ChartSlot[] = doc?.slots ?? [{ id: 's1', tf: per.tf, chartType: prefs.chartType, indicators: prefs.indicators }]
  const changeGrid = (g: GridKind) => {
    if (!doc || g === gridKind || layoutFailed) return
    const seed: ChartSlot = { id: 's1', account: accountId, symbol: per.symbol, tf: per.tf, chartType: prefs.chartType, indicators: [] }
    const r = setGrid(getDoc() ?? doc, g, activeSlotId, seed)
    updateLayout(() => r.doc)
    if (r.activeId !== activeSlotId) selectSlot(r.activeId)
  }
  // (efek sinkron grid dipindah ke atas return awal: hook tidak boleh dipanggil setelah return kondisional)
  const changeSync = (k: keyof LayoutSync, v: boolean) => { if (doc && !layoutFailed) updateLayout((d) => ({ ...d, sync: { ...d.sync, [k]: v } })) }
  const slotView = (s: ChartSlot) => {
    const acc = accounts.find((a) => a.id === s.account)?.id ?? accounts[0].id
    const symbol = s.symbol ?? prefs.perAccount[acc]?.symbol ?? 'XAUUSD'
    return { acc, symbol }
  }
  const accName = (id: string) => { const a = accounts.find((x) => x.id === id); return a ? `${a.broker} ${a.login}` : id }
  const paneInfo = (s: ChartSlot, i: number) => {
    const v = slotView(s)
    const sym = v.acc === accountId ? display(v.symbol) : v.symbol
    const a = accounts.find((x) => x.id === v.acc)
    const act = gridSlots.find((x) => x.id === activeSlotId)
    const hint = sync?.symbol && act?.symbol && s.id !== act.id && s.symbol !== act.symbol ? `tanpa ${display(act.symbol)}` : undefined
    return { hint, title: `${sym} · ${s.tf} · ${s.chartType}`, account: a ? `${a.broker.slice(0, 1).toUpperCase()}${String(a.login).slice(-4)}` : '', aria: `Chart ${i + 1}: ${sym} ${s.tf}` }
  }
  const activate = (id: string) => {
    if (id === activeSlotId) return
    selectSlot(id)
    setFlashKey(id + Date.now())
  }
  const renderChart = (slot: ChartSlot, active: boolean) => {
    const v = slotView(slot)
    const common = { settings: active ? (chartPreview ?? prefs.chartSettings) : (slot.chartSettings ?? prefs.chartSettings),
                     candleTimer: prefs.candleTimer, hideIndicators: hidden.indicators, hidePositions: hidden.positions, cursor }
    if (!active) {
      return <PaneData active={false} syncId={slot.id} accountId={v.acc} symbol={v.symbol} tf={slot.tf} chartType={slot.chartType} indicators={slot.indicators}
                       health={health[v.acc]} {...common} />
    }
    return (
          <PaneData active syncId={slot.id} digits={digits(per.symbol)} accountId={accountId} symbol={per.symbol} tf={per.tf}
                     chartType={prefs.chartType} indicators={prefs.indicators} health={health[accountId]}
                     positions={trading.positions} orders={trading.orders} canTrade={ready && unlocked}
                     onChart={setChart} hideIndicators={hidden.indicators} hidePositions={hidden.positions} cursor={cursor}
                     settings={common.settings} candleTimer={prefs.candleTimer} menuBlocked={!!drawings.activeTool}
                     onContextMenu={(m) => { setChartMenu(m); setSettingsOpen(false) }}
                     replay={replay.source} onPickBar={replay.mode === 'pick' ? replay.pickBar : undefined}>
            <ReplayBar replay={replay} />
            <AlertLines chart={chart} alerts={alerts.alerts} symbol={per.symbol} monitored={alerts.monitored}
                        digits={digits(per.symbol)} hidden={replaying} onMove={moveAlert} />
            <DraftLines chart={chart} lines={draft && draft.accountId === accountId && draft.symbol === per.symbol ? draft.lines : []}
                        digits={digits(per.symbol)} hidden={replaying} locked={!!drawings.activeTool}
                        onMove={(kind, price) => setDraftMove((m) => ({ nonce: (m?.nonce ?? 0) + 1, kind, price }))} />
            <ReplayLines chart={chart} positions={replay.sim.positions} currency={replay.sim.currency} digits={digits(per.symbol)} />
            {rtMarks && replay.mode === 'play' && rtMarks.trade.account_id === accountId && rtMarks.trade.symbol === per.symbol && (
              <ReplayTradeMarks chart={chart} trade={rtMarks.trade} deals={rtMarks.deals} sltp={rtMarks.sltp} tf={rtMarks.tf} cursorTime={replay.state.cursorTime} digits={digits(per.symbol)} offsetMs={replay.offsetMs} />
            )}
            {rtMsg && replay.mode === 'play' && <div className="chart-error ok" role="status" onClick={() => setRtMsg('')}>{rtMsg} <X size={12} aria-hidden /></div>}
            {replay.notice && <div className="chart-error ok" role="status" onClick={replay.clearNotice}>{replay.notice} <X size={12} aria-hidden /></div>}
            {dprefs.favbar && <FavBar drawings={drawings} favorites={dprefs.favorites} onClose={() => setDrawingPrefs({ favbar: false })} />}
            <FloatingProps drawings={drawings} onAlert={replaying ? undefined : () => setDialog('drawingalert')}>
              {drawings.selected && POSITION_TOOLS.has(drawings.selected.tool) && (
                <PositionOrder drawing={drawings.selected} accountId={accountId} symbol={per.symbol} label={display(per.symbol)}
                               tradeMode={tradeMode} realKeys={realKeys} ready={ready && !replay.source} commands={trading.commands} settings={tradeSettings}
                               setExtra={drawings.setExtra} />
              )}
            </FloatingProps>
            {drawings.activeTool && (
              <div className="drawing-hint" role="status">
                Menggambar {toolById(drawings.activeTool)?.name ?? drawings.activeTool} · Esc batal
                {toolById(drawings.activeTool)?.points === 'free' && <button className="primary" onClick={drawings.finishFree}>Selesai</button>}
                <button className="ghost" onClick={drawings.cancel}>Batal</button>
              </div>
            )}
            {drawings.blockedReason && drawings.ready && <div className="drawing-hint muted">{drawings.blockedReason}</div>}
            {drawings.message && <div className="chart-error" onClick={drawings.clearMessage}>{drawings.message} <X size={12} aria-hidden /></div>}
            <button className={`draw-fab ${drawer ? 'open' : ''}`} aria-label="Alat gambar" aria-expanded={drawer} onClick={() => setDrawer((v) => !v)}><Pencil size={18} aria-hidden /></button>
          </PaneData>
    )
  }

  return (
    <DialogSizeContext.Provider value={dialogCtx}>
    <div className={`app view-${view}${focusMode.focus ? ' focus-mode' : ''}`}
         style={{ '--side-w': `${sideP.collapsed ? 0 : sideP.size}px`, '--bottom-h': `${bottomP.collapsed ? 34 : bottomP.size}px` } as import('react').CSSProperties}>
      <div className="topwrap">
      <Topbar
        accounts={accounts} health={health} accountId={accountId}
        onAccount={(id) => updatePrefs((p) => ({ ...p, account: id }))}
        symbolLabel={display(per.symbol)} onOpenSymbol={() => setDialog('symbol')}
        tf={per.tf} onTf={(tf) => setPer({ tf })}
        tfFavs={effectiveTfFavorites(prefs.tfFavorites)}
        onToggleTfFav={(tf) => updatePrefs((p) => ({ ...p, tfFavorites: toggleTfFavorite(effectiveTfFavorites(p.tfFavorites), tf) }))}
        chartType={prefs.chartType} onChartType={(chartType) => updatePrefs((p) => ({ ...p, chartType }))}
        chartTypeFavs={prefs.chartTypeFavorites ?? []}
        onToggleChartTypeFav={(t) => updatePrefs((p) => ({ ...p, chartTypeFavorites: toggleFavorite(p.chartTypeFavorites ?? [], t) }))}
        snapshotInfo={() => {
          if (!chart) return null
          const acc = accounts.find((a) => a.id === accountId)
          const bg = getComputedStyle(document.querySelector('.chart-wrap') ?? document.body).backgroundColor
          return { chart, symbol: display(per.symbol), tf: per.tf, account: acc ? `${acc.broker} ${acc.login}` : accountId,
                   timezone: (chartPreview ?? prefs.chartSettings)?.timezone ?? '', bg: bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#131722' }
        }}
        replayOn={replaying} onReplay={replay.toggle} onAlert={() => { setAlertPrice(undefined); setDialog('alert') }}
        settingsOpen={settingsOpen} onSettingsOpen={setSettingsOpen} focusOn={focusMode.focus} onFocus={focusMode.toggle}
        onOpenJournal={() => setJournalOpen(true)} onAttachSnapshot={(b) => setAttachBlob(b)}
        onOpenIndicators={() => setDialog('indicators')} onOpenChartSettings={() => setChartDlg(true)} onOpenSymbolMap={() => setDialog('symbolmap')}
        theme={prefs.theme} onTheme={(theme) => updatePrefs((p) => ({ ...p, theme }))}
        candleTimer={prefs.candleTimer} onCandleTimer={(candleTimer) => updatePrefs((p) => ({ ...p, candleTimer }))}
        onLogout={() => api.logout().finally(onLogout)}
        layoutMenu={!layoutFailed && doc ? (
          <LayoutMenu layouts={layout.layouts} activeId={layout.id} activeName={layout.name} defaultId={rawPrefs?.defaultLayoutId}
                      autosave={doc.autosave} dirty={layout.dirty} onSwitch={layout.switchTo} onSave={layout.saveNow}
                      onSaveAs={layout.saveAs} onRename={layout.rename} onDelete={layout.remove}
                      onSetDefault={() => { if (layout.id) updateRaw((r) => ({ ...r, defaultLayoutId: layout.id! })) }}
                      onAutosave={(on) => layout.update((d) => ({ ...d, autosave: on }))} />
        ) : undefined}
        eco={eco.available ? { on: eco.on, restart: eco.on !== eco.applied, onToggle: (on) => { void setEcoOn(on).catch(() => setError('Mode hemat belum bisa diubah. Coba lagi.')) } } : undefined}
        gridPicker={!layoutFailed && doc ? <GridPicker grid={gridKind} onPick={changeGrid} sync={doc.sync} onSync={changeSync} maxCells={ecoOn ? ECO_MAX_CHARTS : 4} /> : undefined}
      />
      <KillSwitch />
      </div>
      {layout.conflict && <LayoutConflictBanner onReload={() => { void layout.reloadFromServer() }} onOverwrite={() => { void layout.overwrite() }} />}
      {error && <div className="banner" onClick={() => setError('')}>{error} <X size={14} aria-hidden /></div>}
      <div className="body">
        <DrawingToolbar chart={chart} drawings={drawings} prefs={dprefs} onPrefs={setDrawingPrefs}
                        cursor={cursor} onCursor={setCursor} lockAll={lockAll} onLockAll={setLockAll}
                        hidden={hidden} onHidden={setHidden} open={drawer}
                        onRemoveIndicators={() => updatePrefs((p) => ({ ...p, indicators: [] }))} />
        <main className="center">
          <ChartGrid grid={gridKind} slots={gridSlots} activeId={activeSlotId ?? gridSlots[0].id} mobile={vp.w < 768} store={layoutStore}
                     info={paneInfo} onActivate={activate} renderChart={renderChart} />
          <Splitter orientation="horizontal" invert label="Tinggi panel bawah" value={bottomP.size} min={L.bottomH.min} max={Math.max(L.bottomH.min, bodyH * 0.7)}
                    collapsed={bottomP.collapsed} onDrag={bottomP.onDrag} onCommit={bottomP.commit} onCollapse={() => bottomP.setCollapsed(true)}
                    onToggleCollapse={bottomP.toggle} toggleLabel={bottomP.collapsed ? 'Buka panel bawah' : 'Lipat panel bawah'} onReset={bottomP.reset} />
          <div className="trade-wrap">
          <TradeTabs accountId={accountId} state={trading} digits={digits} display={display}
                     canTrade={ready && unlocked} tab={view === 'accounts' ? 'accounts' : undefined}
                     chartSymbol={per.symbol} bulkLock={replaying ? 'Tidak tersedia saat replay' : undefined}
                     accountsPanel={statusPanel}
                     drawingsPanel={<ObjectTree drawings={drawings} digits={digits(per.symbol)} />}
                     alertsPanel={<AlertsTab alerts={alerts.alerts} monitored={alerts.monitored} accountId={accountId} display={display}
                                             digits={digits} reload={alerts.reload} notifyPanel={<NotifyPanel />} />}
                     alertCount={alerts.alerts.filter((a) => a.status === 'active').length}
                     replayJournal={<JournalTab accountId={accountId} refreshKey={replay.savedCount} display={display} />} />
          </div>
        </main>
        <Splitter orientation="vertical" invert label="Lebar kolom kanan" value={sideP.size} min={L.sideW.min} max={Math.min(L.sideW.max, Math.max(L.sideW.min, vp.w * 0.45))}
                  collapsed={sideP.collapsed} onDrag={sideP.onDrag} onCommit={sideP.commit} onCollapse={() => sideP.setCollapsed(true)}
                  onToggleCollapse={sideP.toggle} toggleLabel={sideP.collapsed ? 'Buka kolom kanan' : 'Lipat kolom kanan'} onReset={sideP.reset} />
        <div className={`side${sideP.collapsed ? ' collapsed' : ''}${splitP.collapsed ? ' order-collapsed' : ''}`} ref={sideRef}>
          <div className="side-tabs seg-ctl" role="tablist" aria-label="Panel samping">
            <button role="tab" aria-selected={sideTab === 'watch'} className={sideTab === 'watch' ? 'on' : ''} onClick={() => setSideTab('watch')}>Watchlist</button>
            <button role="tab" aria-selected={sideTab === 'bot'} className={sideTab === 'bot' ? 'on' : ''} onClick={() => setSideTab('bot')}>Bot</button>
          </div>
          <div className="side-top" style={{ flexBasis: splitP.collapsed ? undefined : `${splitP.size * 100}%` }}>
          {sideTab === 'bot' ? <BotsTab accountId={accountId} symbol={per.symbol} tf={per.tf} realAccount={isRealMode(tradeMode)} /> : (
          <Watchlist accountId={accountId} symbols={watch} display={display} digits={digits}
                     available={rows.map((r) => r.name)} active={per.symbol}
                     onSelect={(symbol) => { setPer({ symbol }); setView('chart') }} onChange={changeWatch} />
          )}
          </div>
          <Splitter orientation="horizontal" label="Pembagi watchlist dan order" value={splitP.size} min={splitMin} max={splitMax} scale={sideH}
                    collapsed={splitP.collapsed} onDrag={splitP.onDrag} onCommit={splitP.commit} onCollapse={() => splitP.setCollapsed(true)}
                    onToggleCollapse={splitP.toggle} toggleLabel={splitP.collapsed ? 'Buka panel order' : 'Lipat panel order'} onReset={splitP.reset} />
          <OrderPanel prefill={orderPrefill} accountId={accountId} symbol={per.symbol} label={display(per.symbol)} tradeMode={tradeMode} realKeys={realKeys}
                      ready={ready} commands={trading.commands} settings={tradeSettings} onSettings={changeTradeSettings}
                      lockedReason={replaying ? 'Chart sedang replay' : undefined} onDraft={setDraft} draftMove={draftMove}
                      accountName={gridKind !== '1' ? accName(accountId) : undefined} flashKey={flashKey} />
        </div>
      </div>
      <MobileNav view={view} onView={setView} onJournal={() => setJournalOpen(true)} />
      {chartMenu && (
        <ChartMenu x={chartMenu.x} y={chartMenu.y} price={chartMenu.price} digits={digits(per.symbol)}
                   bid={quote?.bid ?? null} ask={quote?.ask ?? null}
                   drawingCount={drawings.count} indicatorCount={prefs.indicators.length} replaying={replaying}
                   orderLock={replaying ? 'Chart sedang replay' : !ready ? 'Akun belum terhubung' : !unlocked ? 'Order diblokir untuk akun ini' : undefined}
                   onClose={() => setChartMenu(null)} onReset={() => resetChartView(chart)}
                   onAlert={(price) => { setAlertPrice(price); setDialog('alert') }}
                   onPrefill={(c, price) => setOrderPrefill({ accountId, symbol: per.symbol, side: c.side, type: c.type, price, nonce: Date.now() })}
                   onRemoveDrawings={drawings.removeAll}
                   onRemoveIndicators={() => updatePrefs((p) => ({ ...p, indicators: [] }))}
                   onSettings={() => setChartDlg(true)} />
      )}
      {journalOpen && (
        <JournalPage accounts={accounts} health={health} onClose={() => setJournalOpen(false)}
                     onOpenChart={(t: JournalTrade) => {
                       // hanya mengubah chart (akun + simbol slot aktif); tidak menyentuh order/posisi
                       if (t.symbol) {
                         const sym = t.symbol
                         updatePrefs((p) => openInChartPrefs(p, t.account_id, sym))
                       }
                       if (t.open_ms) setScrollTo(t.open_ms)
                       setJournalOpen(false); setView('chart')
                     }}
                     onReplayTrade={askReplayTrade} />
      )}
      {rtConfirm && (
        <Modal title="Ganti replay?" onClose={() => setRtConfirm(null)}
               footer={<><Button variant="ghost" onClick={() => setRtConfirm(null)}>Batal</Button><Button variant="primary" onClick={() => launchReplayTrade(rtConfirm)}>Ganti replay</Button></>}>
          Replay yang sedang berjalan ditutup dan posisi simulasinya di-Flat, lalu replay trade #{rtConfirm.position_id} dimulai.
        </Modal>
      )}
      {eco.available && eco.offer && <EcoOffer ramGb={eco.ram_gb} onYes={() => { void setEcoOn(true).catch(() => setError('Mode hemat belum bisa dinyalakan. Coba lagi.')) }} onLater={() => { void dismissEcoOffer() }} />}
      {attachBlob && <AttachDialog accountId={accountId} symbol={per.symbol} blob={attachBlob} onClose={() => setAttachBlob(null)} />}
      {alerts.toast && <div className="alert-toast" role="status" onClick={alerts.dismissToast}>{alerts.toast} <X size={12} aria-hidden /></div>}
      {dialog === 'alert' && (
        <AlertDialog accountId={accountId} symbol={per.symbol} label={display(per.symbol)} digits={digits(per.symbol)}
                     chartTf={per.tf} customTfs={effectiveTfFavorites(prefs.tfFavorites).filter(isCustomTf)} instances={prefs.indicators.filter((i) => scriptIdOf(i.type) === null)} lockedInstance={alertInst ?? undefined}
                     initialPrice={alertPrice}
                     onClose={() => { setDialog(null); setAlertInst(null); setAlertPrice(undefined) }} onCreated={alerts.reload} />
      )}
      {dialog === 'drawingalert' && drawings.selected && (
        <DrawingAlertDialog accountId={accountId} symbol={per.symbol} label={display(per.symbol)} drawing={drawings.selected}
                            tf={per.tf} onClose={() => setDialog(null)} onCreated={alerts.reload} />
      )}
      {chartDlg && (
        <ChartSettingsDialog theme={resolvedTheme} initial={prefs.chartSettings ?? {}} watermarkDefault={`${per.symbol}, ${per.tf}`}
                             templates={prefs.chartSettingTemplates ?? []}
                             onTemplates={(chartSettingTemplates) => updatePrefs((p) => ({ ...p, chartSettingTemplates }))}
                             onPreview={setChartPreview}
                             onSave={(s) => {
                               updatePrefs(({ chartSettings: _old, ...p }) => (Object.keys(s).length ? { ...p, chartSettings: s } : p))
                               setChartPreview(null); setChartDlg(false)
                             }}
                             onCancel={() => { setChartPreview(null); setChartDlg(false) }} />
      )}
      {dialog === 'symbol' && <SymbolSearch rows={rows} onPick={(symbol) => setPer({ symbol })} onClose={() => setDialog(null)} />}
      {dialog === 'indicators' && (
        <IndicatorDialog value={prefs.indicators} onChange={(indicators) => updatePrefs((p) => ({ ...p, indicators }))}
                         note={prefs.indicatorNote} onNoteSeen={() => updatePrefs(({ indicatorNote: _seen, ...p }) => p)}
                         onCreateAlert={(inst) => { setAlertInst(inst); setDialog('alert') }}
                         onClose={() => setDialog(null)} />
      )}
      {dialog === 'symbolmap' && (
        <SymbolMap accountId={accountId} label={`${account.broker} · ${account.login}`} onClose={() => setDialog(null)} onSaved={loadSymbols} />
      )}
    </div>
    </DialogSizeContext.Provider>
  )
}

/** Ukuran jendela (untuk batas dinamis panel); diperbarui saat resize. */
function useViewport() {
  const [v, setV] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const on = () => setV({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return v
}
