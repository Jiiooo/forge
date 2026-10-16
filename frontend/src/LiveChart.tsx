import { useEffect, useRef, useState } from 'react'
import { dispose, init, type KLineData, type Period } from 'klinecharts'
import { getCandles, getSymbols, live, TIMEFRAMES, type Bar, type Health, type Tf } from './api'

const PERIOD: Record<Tf, Period> = {
  M1: { type: 'minute', span: 1 }, M5: { type: 'minute', span: 5 }, M15: { type: 'minute', span: 15 },
  M30: { type: 'minute', span: 30 }, H1: { type: 'hour', span: 1 }, H4: { type: 'hour', span: 4 },
  D1: { type: 'day', span: 1 }, W1: { type: 'week', span: 1 }, MN1: { type: 'month', span: 1 },
}

const toK = (b: Bar): KLineData => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })

export function LiveChart({ accountId, health }: { accountId: string; health: Health | undefined }) {
  const el = useRef<HTMLDivElement>(null)
  const [symbol, setSymbol] = useState('XAUUSD')
  const [tf, setTf] = useState<Tf>('M15')
  const [symbols, setSymbols] = useState<string[]>([])
  const [error, setError] = useState('')
  const ready = health?.state === 'HEALTHY' || health?.state === 'DEGRADED'
  const offsetKnown = health?.offset_known ?? false

  useEffect(() => {
    if (!ready) return
    getSymbols(accountId)
      .then((rows) => setSymbols(rows.map((r) => r.name).sort()))
      .catch((e: Error) => setError(e.message))
  }, [accountId, ready])

  useEffect(() => {
    if (!el.current || !ready) return
    setError('')
    const chart = init(el.current, { styles: 'dark' })
    if (!chart) return
    chart.createIndicator('VOL')
    chart.setSymbol({ ticker: symbol, pricePrecision: symbol.startsWith('XAU') ? 2 : 5, volumePrecision: 0 })
    chart.setPeriod(PERIOD[tf])
    let unsub: (() => void) | undefined
    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback }) => {
        try {
          if (type === 'init') {
            const r = await getCandles(accountId, symbol, tf, 1000)
            callback(r.bars.map(toK), { backward: r.bars.length > 0 })
          } else if (type === 'backward' && timestamp != null) {
            // riwayat lebih lama: lazy-load lewat parameter `to` (maks 5000 per permintaan)
            const r = await getCandles(accountId, symbol, tf, 1000, timestamp - 1)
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
    return () => {
      window.removeEventListener('resize', onResize)
      unsub?.()
      dispose(chart) // dispose lewat instance: aman untuk efek ganda React StrictMode
    }
    // offsetKnown ikut: saat zona waktu baru terdeteksi, data dimuat ulang dalam UTC
  }, [accountId, symbol, tf, ready, offsetKnown])

  return (
    <div className="chart-card">
      <div className="chart-toolbar">
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)} aria-label="Simbol">
          {(symbols.length ? symbols : [symbol]).map((s) => <option key={s}>{s}</option>)}
        </select>
        <div className="tfs">
          {TIMEFRAMES.map((t) => (
            <button key={t} className={t === tf ? 'on' : ''} onClick={() => setTf(t)}>{t}</button>
          ))}
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {/* Elemen chart selalu ada: kalau diganti placeholder, dispose() KLineChart gagal (removeChild). */}
      <div className="chart-wrap">
        <div ref={el} className="chart" />
        {!ready && <div className="placeholder">Menunggu akun terhubung…</div>}
      </div>
    </div>
  )
}
