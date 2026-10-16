import { useEffect, useRef, useState } from 'react'
import { dispose, init, type Chart, type KLineData, type Period } from 'klinecharts'
import { api, live, type Bar, type Health, type Tf } from '../api'
import { INDICATORS, type ChartType, type IndicatorPref } from '../store'

const PERIOD: Record<Tf, Period> = {
  M1: { type: 'minute', span: 1 }, M5: { type: 'minute', span: 5 }, M15: { type: 'minute', span: 15 },
  M30: { type: 'minute', span: 30 }, H1: { type: 'hour', span: 1 }, H4: { type: 'hour', span: 4 },
  D1: { type: 'day', span: 1 }, W1: { type: 'week', span: 1 }, MN1: { type: 'month', span: 1 },
}
const CANDLE_PANE = 'candle_pane'

const toK = (b: Bar): KLineData => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })

function applyIndicators(chart: Chart, prefs: IndicatorPref[]) {
  chart.removeIndicator()
  for (const p of prefs) {
    const def = INDICATORS.find((d) => d.name === p.name)
    if (!def) continue
    if (def.main) chart.createIndicator({ name: def.name, calcParams: p.params, paneId: CANDLE_PANE }, true)
    else chart.createIndicator({ name: def.name, calcParams: p.params })
  }
}

interface Props {
  accountId: string
  symbol: string
  digits: number
  tf: Tf
  chartType: ChartType
  indicators: IndicatorPref[]
  health: Health | undefined
}

export function LiveChart({ accountId, symbol, digits, tf, chartType, indicators, health }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const chartRef = useRef<Chart | null>(null)
  const [error, setError] = useState('')
  const ready = health?.state === 'HEALTHY' || health?.state === 'DEGRADED'
  const offsetKnown = health?.offset_known ?? false
  const latest = useRef({ chartType, indicators })
  latest.current = { chartType, indicators }

  useEffect(() => {
    if (!el.current || !ready) return
    setError('')
    const chart = init(el.current, { styles: 'dark' })
    if (!chart) return
    chartRef.current = chart
    chart.setStyles({ candle: { type: latest.current.chartType } })
    applyIndicators(chart, latest.current.indicators)
    chart.setSymbol({ ticker: symbol, pricePrecision: digits, volumePrecision: 0 })
    chart.setPeriod(PERIOD[tf])
    let unsub: (() => void) | undefined
    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback }) => {
        try {
          if (type === 'init') {
            const r = await api.candles(accountId, symbol, tf, 1000)
            callback(r.bars.map(toK), { backward: r.bars.length > 0 })
          } else if (type === 'backward' && timestamp != null) {
            // riwayat lebih lama: lazy-load lewat parameter `to` (maks 5000 per permintaan)
            const r = await api.candles(accountId, symbol, tf, 1000, timestamp - 1)
            const older = r.bars.filter((b) => b.t < timestamp)
            callback(older.map(toK), { backward: older.length > 0 })
          } else {
            callback([], false)
          }
        } catch (e) {
          setError((e as Error).message)
          callback([], false)
        }
      },
      subscribeBar: ({ callback }) => {
        unsub = live.subscribeBars(accountId, symbol, tf, (b) => callback(toK(b)))
      },
      unsubscribeBar: () => unsub?.(),
    })
    const onResize = () => chart.resize()
    window.addEventListener('resize', onResize)
    const ro = new ResizeObserver(onResize)
    ro.observe(el.current)
    return () => {
      window.removeEventListener('resize', onResize)
      ro.disconnect()
      unsub?.()
      chartRef.current = null
      dispose(chart) // lewat instance: aman untuk efek ganda React StrictMode
    }
    // offsetKnown ikut: saat zona waktu baru terdeteksi, data dimuat ulang dalam UTC
  }, [accountId, symbol, digits, tf, ready, offsetKnown])

  useEffect(() => { chartRef.current?.setStyles({ candle: { type: chartType } }) }, [chartType])
  useEffect(() => { if (chartRef.current) applyIndicators(chartRef.current, indicators) }, [indicators])

  return (
    <div className="chart-wrap">
      {/* Elemen chart selalu ada: kalau diganti placeholder, dispose() KLineChart gagal (removeChild). */}
      <div ref={el} className="chart" />
      {!ready && <div className="placeholder">Menunggu akun terhubung…</div>}
      {error && <div className="chart-error">{error}</div>}
    </div>
  )
}
