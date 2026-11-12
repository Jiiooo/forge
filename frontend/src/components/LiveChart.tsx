import { emitCrosshair, emitTime, registerChart } from '../layout/syncBus'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { dispose, init, type Chart, type KLineData, type OverlayEvent, type Period } from 'klinecharts'
import { api, live, newClientId, sendCommand, type Bar, type Health, type PendingOrder, type Position, type Tf } from '../api'
import type { ChartType, IndicatorInstance } from '../store'
import { defOf } from '../chart/chartTypes'
import { mergeBar, toHeikinAshi } from '../chart/heikinAshi'
import { syncSeries } from '../chart/seriesIndicator'
import { maxHorizon, syncMt5Indicators } from '../indicators/mt5/register'
import { syncPineIndicators } from '../pine/chart'
import { scriptIdOf, scriptsStore } from '../pine/scripts'
import { TradeLineChip, type PendingMove } from '../chart/TradeLineChip'
import {
  GROUP_ID, LONG_PRESS_MS, OVERLAY_NAME, linesFor, linesKey, modifyRequest, plSign, registerTradeLineOverlay,
  type LineExtend, type TradeLine,
} from '../chart/tradeLines'
import { money } from '../trading/validate'
import { benchCount, runBench, type BenchResult } from '../drawing/bench'
import type { CursorMode } from '../drawing/catalog'
import type { ReplaySource } from '../replay/useReplay'
import { useResolvedTheme } from '../theme'
import { STALE_AFTER_MS, barCloseMs, formatCountdown, updateSkew } from '../chart/candleTimer'
import { X } from 'lucide-react'
import { overlayRightClickRecent, priceAt } from '../chart/chartMenuLogic'
import { attachLongPress } from '../chart/useLongPress'
import { backgroundCss, extraSettings, mergeStyles, watermarkText, type ChartSettings } from '../chart/chartSettings'

const PERIOD: Record<Tf, Period> = {
  M1: { type: 'minute', span: 1 }, M5: { type: 'minute', span: 5 }, M15: { type: 'minute', span: 15 },
  M30: { type: 'minute', span: 30 }, H1: { type: 'hour', span: 1 }, H4: { type: 'hour', span: 4 },
  D1: { type: 'day', span: 1 }, W1: { type: 'week', span: 1 }, MN1: { type: 'month', span: 1 },
}
const CANDLE_PANE = 'candle_pane'
const RIGHT_MARGIN_PX = 80   // sama dengan bawaan KLineChart

const toK = (b: Bar): KLineData => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })

/** Sinkronkan indikator MT5 ke chart; ruang kanan bar terakhir disesuaikan agar nilai masa depan (shift) terlihat. */
function applyIndicators(chart: Chart, prefs: IndicatorInstance[], applied: Map<string, string>) {
  syncMt5Indicators(chart, prefs, applied)
  syncPineIndicators(chart, prefs, applied)
  const bar = chart.getBarSpace().bar
  chart.setOffsetRightDistance(Math.max(RIGHT_MARGIN_PX, (maxHorizon(prefs) + 2) * bar))
}

interface Props {
  accountId: string
  symbol: string
  digits: number
  tf: Tf
  chartType: ChartType
  indicators: IndicatorInstance[]
  health: Health | undefined
  positions?: Position[]
  orders?: PendingOrder[]
  canTrade?: boolean
  onChart?: (chart: Chart | null) => void   // chart siap (data awal termuat) untuk lapisan gambar
  hideIndicators?: boolean
  hidePositions?: boolean
  cursor?: CursorMode
  replay?: ReplaySource                       // bar replay aktif: data dari pengendali replay, bukan live
  onPickBar?: (timestamp: number) => void     // mode pilih bar awal replay: klik bar → panggil
  onContextMenu?: (p: { x: number; y: number; price: number }) => void   // T10-1: klik kanan / tekan lama di candle pane (x,y = koordinat layar)
  menuBlocked?: boolean                       // sedang menggambar: menu tidak dibuka
  settings?: ChartSettings                    // T10-2: override pengaturan chart atas palet tema
  candleTimer?: boolean                       // hitung mundur tutup bar di bawah label harga (opsi menu ⚙)
  syncId?: string                             // T13A-3: id slot; chart ikut sinkron crosshair/waktu lewat layout/syncBus
  active?: boolean                            // T13A-2: chart slot aktif (berganti → `onChart` dipanggil ulang untuk lapisan gambar)
  children?: ReactNode                        // elemen di atas chart (properti gambar, tombol Selesai)
}

const CHART_FONT = "'IBM Plex Sans', -apple-system, 'Segoe UI', Roboto, sans-serif"
/** Palet kanvas per tema (kanvas tidak bisa memakai var() CSS; nilai sama dengan tokens.css). */
const CHART_PALETTE = {
  dark: { grid: '#232733', axis: '#363a45', text: '#8f93a0', crossLine: '#787b86', crossBg: '#363a45', crossText: '#d1d4dc', sep: '#2a2e39', up: '#089981', down: '#f23645', tip: '#d1d4dc' },
  light: { grid: '#eef0f6', axis: '#c9cdd8', text: '#5d606b', crossLine: '#787b86', crossBg: '#131722', crossText: '#ffffff', sep: '#e0e3eb', up: '#089981', down: '#f23645', tip: '#131722' },
} as const

/** Gaya KLineChart (grid, sumbu, teks, crosshair, candle) dari palet tema. Tidak menyentuh logika data. */
export function chartStyles(theme: 'dark' | 'light') {
  const c = CHART_PALETTE[theme]
  const line = (color: string) => ({ color })
  const axis = {
    axisLine: line(c.axis), tickLine: line(c.axis),
    tickText: { color: c.text, family: CHART_FONT, size: 11 },
  }
  const cross = (extra = {}) => ({
    line: { color: c.crossLine },
    text: { color: c.crossText, backgroundColor: c.crossBg, borderColor: c.crossBg, family: CHART_FONT, size: 11, ...extra },
  })
  return {
    grid: { horizontal: line(c.grid), vertical: line(c.grid) },
    xAxis: axis,
    yAxis: axis,
    separator: { color: c.sep },
    crosshair: { horizontal: cross(), vertical: cross() },
    candle: {
      bar: {
        upColor: c.up, downColor: c.down, noChangeColor: c.text,
        upBorderColor: c.up, downBorderColor: c.down, noChangeBorderColor: c.text,
        upWickColor: c.up, downWickColor: c.down, noChangeWickColor: c.text,
      },
      priceMark: {
        last: { upColor: c.up, downColor: c.down, text: { family: CHART_FONT } },
        high: { color: c.text, textFamily: CHART_FONT },
        low: { color: c.text, textFamily: CHART_FONT },
      },
      tooltip: { title: { color: c.tip, family: CHART_FONT }, legend: { color: c.tip, family: CHART_FONT } },
    },
    indicator: { tooltip: { title: { color: c.tip, family: CHART_FONT }, legend: { color: c.tip, family: CHART_FONT } } },
  }
}

/** Gaya timer candle: teks tambahan di bawah label harga terakhir; warna ikut naik/turun dari token tema. */
export function timerStyles(theme: 'dark' | 'light', show: boolean, settings?: ChartSettings) {
  const c = CHART_PALETTE[theme]
  const up = settings?.body?.on === false ? c.up : (settings?.body?.up ?? c.up)
  const down = settings?.body?.on === false ? c.down : (settings?.body?.down ?? c.down)
  const bg = (d: { current: KLineData | null }) => (d.current && d.current.close < d.current.open ? down : up)
  return {
    candle: { priceMark: { last: { extendTexts: [{
      show, position: 'below_price', updateInterval: 1000, color: '#ffffff', size: 11, family: CHART_FONT, weight: 'normal',
      paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderSize: 0, borderStyle: 'solid', borderColor: 'transparent',
      borderRadius: 2, backgroundColor: bg,
    }] } } },
  }
}

export function LiveChart({ accountId, symbol, digits, tf, chartType, indicators, health,
                            positions = [], orders = [], canTrade = false, onChart, hideIndicators = false,
                            hidePositions = false, cursor = 'cross', replay, onPickBar, candleTimer = true, settings, onContextMenu, menuBlocked = false, active = true, syncId, children }: Props) {
  const activeSyncRef = useRef(active)
  activeSyncRef.current = active
  const el = useRef<HTMLDivElement>(null)
  const chartRef = useRef<Chart | null>(null)
  const [error, setError] = useState('')
  const [dataReady, setDataReady] = useState(0)
  const ready = health?.state === 'HEALTHY' || health?.state === 'DEGRADED'
  const offsetKnown = health?.offset_known ?? false
  const shownIndicators = useMemo(() => (hideIndicators ? [] : indicators), [hideIndicators, indicators])
  const replaying = !!replay
  const replayRef = useRef(replay)
  replayRef.current = replay
  const resetSeen = useRef(-1)
  const scriptsVersion = useSyncExternalStore(scriptsStore.subscribe, scriptsStore.getVersion)   // skrip Pine termuat/berubah → sinkron ulang
  const hasPine = shownIndicators.some((i) => scriptIdOf(i.type) !== null)
  useEffect(() => { if (hasPine) void scriptsStore.load() }, [hasPine])
  const appliedRef = useRef(new Map<string, string>())   // id instance → tanda terakhir yang diterapkan ke chart
  const latest = useRef({ chartType, indicators: shownIndicators })
  latest.current = { chartType, indicators: shownIndicators }
  const theme = useResolvedTheme()
  const themeRef = useRef(theme)
  themeRef.current = theme
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const extra = extraSettings(settings ?? {})

  useEffect(() => {
    if (!el.current || !ready) return
    setError('')
    const chart = init(el.current, { styles: 'dark' })
    if (!chart) return
    chartRef.current = chart
    chart.setStyles(mergeStyles(chartStyles(themeRef.current), settingsRef.current ?? {}) as never)
    prevHa.current = latest.current.chartType === 'heikin'
    syncSeries(chart, defOf(latest.current.chartType), themeRef.current, settingsRef.current)
    chart.setTimezone(extraSettings(settingsRef.current ?? {}).timezone)
    appliedRef.current = new Map()
    applyIndicators(chart, latest.current.indicators, appliedRef.current)
    chart.setSymbol({ ticker: symbol, pricePrecision: extraSettings(settingsRef.current ?? {}).pricePrecision ?? digits, volumePrecision: 0 })
    chart.setPeriod(PERIOD[tf])
    let unsub: (() => void) | undefined
    const rp = replayRef.current
    resetSeen.current = rp?.resetKey ?? -1
    // Heikin Ashi: `raw` = bar nyata, `shown(list)` = yang dikirim ke chart (HA bila tipe aktif, dihitung dari seluruh daftar)
    let raw: KLineData[] = []
    const isHa = () => latest.current.chartType === 'heikin'
    const shown = (list: KLineData[]) => (isHa() ? toHeikinAshi(list) : list)
    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback: cb }) => {
        const callback: typeof cb = (data, more) => {
          const d = data as KLineData[]
          if (type === 'init') { raw = d; cb(shown(d), more) }
          else if (type === 'forward') { raw = [...d, ...raw]; cb(isHa() ? toHeikinAshi(raw).slice(0, d.length) : d, more) }
          else cb(data, more)
        }
        try {
          // KLineChart v10: 'forward' = data LEBIH LAMA (ditempel di kiri), 'backward' = data lebih baru (di kanan).
          // Data baru datang lewat subscribeBar, jadi 'backward' tidak pernah diminta.
          if (rp) {
            // replay: hanya bar sampai kursor; tidak pernah memuat bar live atau riwayat lebih lama dari yang dimiliki pengendali
            callback(type === 'init' ? rp.bars(tf) : [], { forward: false, backward: false })
            if (type === 'init') setDataReady((n) => n + 1)
          } else if (type === 'init') {
            const r = await api.candles(accountId, symbol, tf, 1000)
            callback(r.bars.map(toK), { forward: r.bars.length > 0, backward: false })
            setDataReady((n) => n + 1)  // garis trading butuh bar terakhir sebagai titik waktu
          } else if (type === 'forward' && timestamp != null) {
            // riwayat lebih lama: lazy-load lewat parameter `to` (maks 5000 per permintaan)
            const r = await api.candles(accountId, symbol, tf, 1000, timestamp - 1)
            const older = r.bars.filter((b) => b.t < timestamp)
            callback(older.map(toK), { forward: older.length > 0 })
          } else {
            callback([], { backward: false })
          }
        } catch (e) {
          setError((e as Error).message)
          callback([], false)
        }
      },
      subscribeBar: ({ callback }) => {
        const push = (k: KLineData) => {
          raw = mergeBar(raw, k)
          callback(isHa() ? toHeikinAshi(raw.slice(-300)).at(-1)! : k)
        }
        if (rp) { rp.bind((k) => push(k)); unsub = () => rp.bind(null) }
        else unsub = live.subscribeBars(accountId, symbol, tf, (b) => push(toK(b)))
      },
      unsubscribeBar: () => unsub?.(),
    })
    // T13A-3: sinkron crosshair (semua pane memancar saat mouse asli bergerak) + waktu (hanya pane aktif)
    let offSync: (() => void) | undefined
    const onXhair = (d: unknown) => { if (syncId) emitCrosshair(syncId, (d as { timestamp?: number }).timestamp ?? null) }
    const onRange = () => { if (syncId && activeSyncRef.current) emitTime(syncId) }
    const leave = () => { if (syncId) emitCrosshair(syncId, null) }
    if (syncId) {
      offSync = registerChart(syncId, chart)
      chart.subscribeAction('onCrosshairChange', onXhair as never)
      chart.subscribeAction('onVisibleRangeChange', onRange as never)
      el.current.addEventListener('pointerleave', leave)
    }
    const syncEl = el.current
    let frame = 0   // paling banyak satu resize per frame (seret splitter memicu banyak event)
    const onResize = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; chart.resize() })
    }
    window.addEventListener('resize', onResize)
    const ro = new ResizeObserver(onResize)
    ro.observe(el.current)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('resize', onResize)
      ro.disconnect()
      unsub?.()
      offSync?.()
      syncEl.removeEventListener('pointerleave', leave)
      chartRef.current = null
      dispose(chart) // lewat instance: aman untuk efek ganda React StrictMode
    }
    // offsetKnown ikut: saat zona waktu baru terdeteksi, data dimuat ulang dalam UTC
  }, [accountId, symbol, digits, tf, ready, offsetKnown, replaying])

  // data replay berubah total (mundur, lompat, mulai ulang, ganti TF dasar): muat ulang lewat data loader
  const resetKey = replay?.resetKey
  useEffect(() => {
    if (resetKey === undefined || resetSeen.current === resetKey) return
    resetSeen.current = resetKey
    chartRef.current?.resetData()
  }, [resetKey])

  // mode pilih bar awal replay
  const picking = !!onPickBar
  const onPickRef = useRef(onPickBar)
  onPickRef.current = onPickBar
  useEffect(() => {
    const chart = chartRef.current
    if (!picking || !chart) return
    // klik tanpa geser = pilih bar di bawah kursor (konversi piksel → indeks bar → waktu bar nyata)
    let down: { x: number; y: number } | null = null
    const node = el.current
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
    const onUp = (e: PointerEvent) => {
      const moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : 99
      down = null
      if (moved >= 5 || !node) return
      const r = node.getBoundingClientRect()
      const pt = chart.convertFromPixel([{ x: e.clientX - r.left, y: e.clientY - r.top }], { paneId: CANDLE_PANE }) as Array<{ dataIndex?: number }>
      const list = chart.getDataList()
      const i = Math.max(0, Math.min(list.length - 1, pt[0]?.dataIndex ?? -1))
      if (list[i]) onPickRef.current?.(list[i].timestamp)
    }
    node?.addEventListener('pointerdown', onDown, true)
    node?.addEventListener('pointerup', onUp, true)
    return () => {
      node?.removeEventListener('pointerdown', onDown, true)
      node?.removeEventListener('pointerup', onUp, true)
    }
  }, [picking, dataReady])

  // T10-1: menu klik kanan (PC) dan tekan lama (HP). Menu bawaan browser selalu ditekan di area chart.
  const ctxRef = useRef(onContextMenu)
  ctxRef.current = onContextMenu
  const blockRef = useRef(menuBlocked || picking)
  blockRef.current = menuBlocked || picking
  const digitsRef = useRef(digits)
  digitsRef.current = digits
  useEffect(() => {
    const node = el.current
    if (!node) return
    const open = (cx: number, cy: number) => {
      const chart = chartRef.current
      if (!chart || blockRef.current || !ctxRef.current || overlayRightClickRecent()) return
      const r = node.getBoundingClientRect()
      const price = priceAt(chart, cx - r.left, cy - r.top, digitsRef.current)
      if (price !== null) ctxRef.current({ x: cx, y: cy, price })
    }
    const onCtx = (e: MouseEvent) => {
      e.preventDefault()
      if ((e as PointerEvent).pointerType === 'touch') return   // sentuh ditangani tekan lama
      open(e.clientX, e.clientY)
    }
    node.addEventListener('contextmenu', onCtx)
    const off = attachLongPress(node, open, () => !blockRef.current)
    return () => { node.removeEventListener('contextmenu', onCtx); off() }
  }, [])

  // Spike 3a: ?bench=N membuat N gambar lalu mengukur waktu frame saat chart digeser (rencana Tahap 3 §1)
  const [bench, setBench] = useState<BenchResult | null>(null)
  const benchFor = useRef<Chart | null>(null)
  useEffect(() => {
    const n = benchCount(window.location.search)
    const chart = chartRef.current
    // satu kali per instance chart; bila chart dibuat ulang (mis. offset/akun berubah), bench diulang di chart baru
    if (!n || !chart || !dataReady || benchFor.current === chart) return
    benchFor.current = chart
    void runBench(chart, n, digits, () => chartRef.current === chart).then((r) => { if (r) setBench(r) })
  }, [dataReady, digits])

  // tipe chart: native/HA = tipe bawaan; tipe seri = area transparan (skala Y dan crosshair tetap dari data) + indikator td_series
  const prevHa = useRef(chartType === 'heikin')
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const def = defOf(chartType)
    syncSeries(chart, def, theme, settings)
    const ha = chartType === 'heikin'
    if (ha !== prevHa.current) { prevHa.current = ha; chart.resetData() }
  }, [chartType, theme, settings, dataReady, ready, offsetKnown, replaying, symbol, tf, accountId])
  // T10-2: gaya = palet tema + override pengguna; sumbu Y, zona waktu, presisi tampilan. Jalan lagi setelah chart dibuat ulang.
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.setStyles(mergeStyles(chartStyles(theme), settings ?? {}) as never)
  }, [theme, settings, symbol, digits, tf, accountId, ready, offsetKnown])
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.setTimezone(extra.timezone)
    chart.overrideYAxis({ paneId: CANDLE_PANE, name: extra.yType, position: extra.yPos } as never)
    const want = extra.pricePrecision ?? digits
    if (chart.getSymbol()?.pricePrecision !== want) chart.setSymbol({ ticker: symbol, pricePrecision: want, volumePrecision: 0 })
  }, [extra.timezone, extra.yType, extra.yPos, extra.pricePrecision, digits, symbol, tf, accountId, ready, offsetKnown, replaying])

  // timer candle: skew jam server dari quote live (hanya akun/simbol aktif)
  const skewRef = useRef<number | null>(null)
  useEffect(() => {
    skewRef.current = null
    return live.subscribeQuotes(accountId, symbol, (q) => { skewRef.current = updateSkew(skewRef.current, q.time_ms - Date.now()) })
  }, [accountId, symbol])
  // tanpa skew (belum ada tick / pasar tutup) timer tersembunyi; jalan lagi setelah chart dibuat ulang (ready/tf/simbol)
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.setStyles(timerStyles(theme, candleTimer && !replaying, settings) as never)
    chart.setFormatter({
      formatExtendText: ({ data }) => {
        const skew = skewRef.current
        if (!candleTimer || replayRef.current || skew === null) return ''
        const now = Date.now() + skew
        const close = barCloseMs(data.timestamp, tf)
        if (now > close + STALE_AFTER_MS) return ''
        return formatCountdown(close - now, tf) ?? ''
      },
    })
  }, [theme, settings, candleTimer, replaying, tf, symbol, digits, accountId, ready, offsetKnown])   // sama dengan deps pembuatan chart
  useEffect(() => { if (chartRef.current) applyIndicators(chartRef.current, shownIndicators, appliedRef.current) }, [shownIndicators, scriptsVersion])

  // lapisan gambar mendapat chart setelah data awal masuk (overlay butuh bar untuk memetakan waktu)
  const onChartRef = useRef(onChart)
  onChartRef.current = onChart
  useEffect(() => {
    if (dataReady) onChartRef.current?.(chartRef.current)
  }, [dataReady])
  useEffect(() => { if (active && dataReady) onChartRef.current?.(chartRef.current) }, [active])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onChartRef.current?.(null), [accountId, symbol, digits, tf, ready, offsetKnown])

  // mode kursor: cross = crosshair penuh, dot = tanpa garis, arrow = crosshair mati (eraser memakai cross)
  useEffect(() => {
    const show = cursor !== 'arrow'
    const lines = cursor !== 'dot'
    chartRef.current?.setStyles({ crosshair: { show, horizontal: { line: { show: lines } }, vertical: { line: { show: lines } } } })
  }, [cursor, dataReady])

  // ---------- garis entry/SL/TP + geser-untuk-ubah (Tahap 2) ----------
  const hideLines = hidePositions || replaying      // garis order/posisi nyata tidak ikut replay
  const lines = useMemo(() => (hideLines ? [] : linesFor(positions, orders, symbol, digits)),
                        [positions, orders, symbol, digits, hideLines])
  const key = linesKey(lines)
  const linesRef = useRef<TradeLine[]>(lines)
  linesRef.current = lines
  const tradeRef = useRef({ positions, orders })
  tradeRef.current = { positions, orders }
  const selected = useRef<string | null>(null)
  const touch = useRef({ isTouch: false, down: 0, held: 0 })
  const [move, setMove] = useState<PendingMove | null>(null)
  const moveRef = useRef<PendingMove | null>(null)
  moveRef.current = move
  const [busy, setBusy] = useState(false)
  const [rebuild, setRebuild] = useState(0)

  // HP: garis baru bisa digeser setelah ditekan lama 500 ms (desain); PC: cukup klik
  useEffect(() => {
    const node = el.current
    if (!node) return
    const down = (e: PointerEvent) => { touch.current = { isTouch: e.pointerType === 'touch', down: Date.now(), held: 0 } }
    const up = () => { touch.current.held = Date.now() - touch.current.down }
    node.addEventListener('pointerdown', down, true)
    node.addEventListener('pointerup', up, true)
    return () => { node.removeEventListener('pointerdown', down, true); node.removeEventListener('pointerup', up, true) }
  }, [])

  const extendOf = useCallback((line: TradeLine, isSelected: boolean): LineExtend =>
    ({ ...line, draggable: line.draggable && canTrade && !replaying, selected: isSelected, digits }), [canTrade, replaying, digits])

  const setLine = useCallback((line: TradeLine, opts: { selected: boolean; price?: number }) => {
    const chart = chartRef.current
    const last = chart?.getDataList().at(-1)
    if (!chart || !last) return
    chart.overrideOverlay({
      id: line.id, lock: !opts.selected, extendData: extendOf(line, opts.selected),
      ...(opts.price !== undefined ? { points: [{ timestamp: last.timestamp, value: opts.price }] } : {}),
    })
  }, [extendOf])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart || moveRef.current) return  // jangan bangun ulang selama chip konfirmasi terbuka
    registerTradeLineOverlay()
    chart.removeOverlay({ groupId: GROUP_ID })
    selected.current = null
    const last = chart.getDataList().at(-1)
    if (!last) return
    const find = (id: string) => linesRef.current.find((l) => l.id === id)
    const onClick = ({ overlay }: OverlayEvent<LineExtend>) => {
      const line = find(overlay.id)
      if (!line || !line.draggable || !canTrade || moveRef.current) return
      if (touch.current.isTouch && touch.current.held < LONG_PRESS_MS) return
      const prev = selected.current && find(selected.current)
      if (prev && prev.id !== line.id) setLine(prev, { selected: false })
      selected.current = line.id
      setLine(line, { selected: true })
    }
    const onDeselected = ({ overlay }: OverlayEvent<LineExtend>) => {
      const line = find(overlay.id)
      if (!line || moveRef.current || selected.current !== line.id) return
      selected.current = null
      setLine(line, { selected: false })
    }
    const onPressedMoveEnd = ({ overlay }: OverlayEvent<LineExtend>) => {
      const line = find(overlay.id)
      const raw = overlay.points[0]?.value
      if (!line || raw === undefined || selected.current !== line.id) return
      const price = Number(raw.toFixed(digits))
      if (price === line.price) { setLine(line, { selected: true, price: line.price }); return }
      const coord = chartRef.current?.convertToPixel({ timestamp: overlay.points[0]?.timestamp, value: price },
                                                    { paneId: CANDLE_PANE }) as { y?: number } | undefined
      const pending: PendingMove = { line, price, y: coord?.y ?? 40, pl: line.kind === 'entry' && line.owner === 'order' ? '—' : '…' }
      setMove(pending)
      if (pending.pl === '…') {
        // P/L di level itu dihitung terminal (order_calc_profit) untuk akun ini sendiri
        const open = line.owner === 'order' ? (tradeRef.current.orders.find((o) => o.ticket === line.ticket)?.price_open ?? line.openPrice)
                                            : line.openPrice
        api.calc({ account_id: accountId, symbol, side: line.side, price: open, sl: price, volume: line.volume }).then((r) => {
          const sign = plSign(line.side, open, price)
          setMove((m) => (m && m.line.id === line.id ? { ...m, pl: `${sign < 0 ? '−' : sign > 0 ? '+' : ''}${money(r.risk_money)} ${r.currency}` } : m))
        }, () => setMove((m) => (m ? { ...m, pl: '—' } : m)))
      }
    }
    for (const line of linesRef.current) {
      chart.createOverlay({
        name: OVERLAY_NAME, groupId: GROUP_ID, id: line.id, paneId: CANDLE_PANE, lock: true, zLevel: 10,
        points: [{ timestamp: last.timestamp, value: line.price }], extendData: extendOf(line, false),
        onClick: onClick as never, onDeselected: onDeselected as never, onPressedMoveEnd: onPressedMoveEnd as never,
      })
    }
  }, [key, dataReady, canTrade, rebuild, digits, accountId, symbol, extendOf, setLine])

  const closeMove = useCallback((revert: boolean) => {
    const m = moveRef.current
    if (m && revert) setLine(m.line, { selected: false, price: m.line.price })  // garis kembali ke posisi semula
    selected.current = null
    setMove(null)
    setRebuild((n) => n + 1)
  }, [setLine])
  const cancelMove = useCallback(() => closeMove(true), [closeMove])

  const confirmMove = async () => {
    const m = moveRef.current
    if (!m) return
    const req = modifyRequest(m.line, m.price, tradeRef.current.positions, tradeRef.current.orders)
    if (!req) { setError('Posisi/order sudah tidak ada'); closeMove(true); return }
    setBusy(true)
    try {
      const c = await sendCommand(newClientId(), accountId, req.kind, req.request)  // satu konfirmasi = satu modify
      if (c.status === 'REJECTED') { setError(`Ditolak: ${c.retcode_text ?? ''}`); closeMove(true) }
      else closeMove(false)
    } catch (e) {
      setError((e as Error).message)
      closeMove(true)
    } finally {
      setBusy(false)
    }
  }

  const bgCss = backgroundCss(settings ?? {})
  const wm = watermarkText(settings ?? {}, `${symbol}, ${tf}`)
  return (
    <div className={`chart-wrap${picking ? ' picking' : ''}${replaying ? ' replaying' : ''}`} style={bgCss ? { background: bgCss } : undefined}>
      {/* Elemen chart selalu ada: kalau diganti placeholder, dispose() KLineChart gagal (removeChild). */}
      {wm && <div className="chart-watermark" aria-hidden style={settings?.watermark?.color ? { color: settings.watermark.color, opacity: 1 } : undefined}>{wm}</div>}
      <div ref={el} className="chart" />
      {replaying && <div className="replay-badge" role="status">REPLAY</div>}
      {chartType === 'heikin' && <div className="ha-badge" title="Heikin Ashi: harga di sumbu dan tooltip adalah nilai HA, bukan harga pasar. Garis order dan bid/ask tetap harga nyata.">HA</div>}
      {chartType === 'volcandle' && <div className="ha-badge" title="Lebar badan = tick volume (volume CFD MT5, bukan volume nyata)">TICK VOL</div>}
      {picking && <div className="drawing-hint" role="status">Klik bar awal replay · Esc batal</div>}
      {!ready && <div className="placeholder">Menunggu akun terhubung…</div>}
      {error && <div className="chart-error" onClick={() => setError('')}>{error} <X size={12} aria-hidden /></div>}
      {bench && (
        <div className="bench-result" role="status">
          {bench.frames < 10
            ? <>Bench gagal: tab tidak terlihat saat diukur (frame {bench.frames}). Buka tab ini di depan, lalu muat ulang.</>
            : <>Bench {bench.objects} objek ({bench.visible} di layar) · {bench.frames} frame · p50 {bench.p50} ms · <b>p95 {bench.p95} ms</b> · maks {bench.max} ms</>}
        </div>
      )}
      {move && <TradeLineChip move={move} digits={digits} busy={busy} error="" onConfirm={confirmMove} onCancel={cancelMove} />}
      {children}
    </div>
  )
}
