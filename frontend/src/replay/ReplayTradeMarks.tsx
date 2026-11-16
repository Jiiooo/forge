// Penanda "Replay trade ini" (D14): panah entry, tanda x exit (tersembunyi sampai kursor lewat), segmen SL/TP.
// Overlay terkunci `tdReplayTrade`, hanya gambar; tidak ada jalur order.
import { useEffect } from 'react'
import { registerOverlay, type Chart, type OverlayFigure } from 'klinecharts'
import type { Tf, JournalTrade } from '../api'
import { bucketStart, tfMs } from './controller'
import { exitDeals, visibleExits, type TradeDeal } from './replayTrade'

const NAME = 'tdReplayTrade'
const GROUP = 'td-replay-trade'
const CANDLE_PANE = 'candle_pane'

interface Ext { kind: 'entry' | 'exit' | 'sl' | 'tp'; label: string; color: string; x2?: number; up?: boolean }
let registered = false
function register() {
  if (registered) return
  registered = true
  registerOverlay<Ext>({
    name: NAME, totalStep: 2, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      const e = overlay.extendData, c = coordinates[0]
      if (!e || !c) return []
      const text = { type: 'text', attrs: { x: c.x + 8, y: c.y, text: e.label, align: 'left', baseline: 'middle' },
                     styles: { color: '#fff', backgroundColor: e.color, size: 11, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 2 } }
      if (e.kind === 'entry') {
        const d = e.up ? 1 : -1
        return [{ type: 'polygon', attrs: { coordinates: [{ x: c.x, y: c.y }, { x: c.x - 6, y: c.y + 10 * d }, { x: c.x + 6, y: c.y + 10 * d }] },
                 styles: { style: 'fill', color: e.color } }, text] as OverlayFigure[]
      }
      if (e.kind === 'exit') {
        return [{ type: 'line', attrs: { coordinates: [{ x: c.x - 5, y: c.y - 5 }, { x: c.x + 5, y: c.y + 5 }] }, styles: { color: e.color, size: 2 } },
                { type: 'line', attrs: { coordinates: [{ x: c.x - 5, y: c.y + 5 }, { x: c.x + 5, y: c.y - 5 }] }, styles: { color: e.color, size: 2 } }, text] as OverlayFigure[]
      }
      const x2 = coordinates[1]?.x ?? c.x
      return [{ type: 'line', attrs: { coordinates: [{ x: c.x, y: c.y }, { x: x2, y: c.y }] }, styles: { color: e.color, size: 1, style: 'dashed', dashedValue: [4, 3] } },
              { ...text, attrs: { ...text.attrs, x: x2 + 4 } }] as OverlayFigure[]
    },
  })
}

const COLORS = { buy: '#2962ff', sell: '#f23645', exit: '#e0a800', sl: '#f23645', tp: '#089981' }

export function ReplayTradeMarks({ chart, trade, deals, tf, cursorTime, digits }: {
  chart: Chart | null; trade: JournalTrade; deals: TradeDeal[]; tf: Tf; cursorTime: number | null; digits: number
}) {
  const shown = visibleExits(deals, cursorTime)
  const key = `${trade.position_id}:${trade.seq}:${tf}:${shown.map((d) => d.ticket).join(',')}:${cursorTime !== null}`
  useEffect(() => {
    if (!chart || cursorTime === null || trade.open_ms === null) return
    register()
    chart.removeOverlay({ groupId: GROUP })
    const t0 = bucketStart(trade.open_ms, tf)
    const buy = trade.side === 'buy'
    const lastExit = exitDeals(deals).at(-1)
    const lastShown = shown.at(-1)
    const add = (id: string, pts: { timestamp: number; value: number }[], ext: Ext) =>
      chart.createOverlay({ name: NAME, groupId: GROUP, id, paneId: CANDLE_PANE, lock: true, zLevel: 9, points: pts, extendData: ext })
    add('entry', [{ timestamp: t0, value: trade.open_price }],
        { kind: 'entry', up: buy, color: buy ? COLORS.buy : COLORS.sell, label: `ENTRY ${buy ? 'BUY' : 'SELL'} ${trade.open_price.toFixed(digits)}` })
    // segmen SL/TP sampai exit terakhir hanya saat exit itu sudah terbuka; sebelumnya pendek (tidak membocorkan waktu exit)
    const endTs = lastShown && lastExit && lastShown.ticket === lastExit.ticket ? bucketStart(lastExit.time_ms, tf) : t0 + 3 * tfMs(tf)
    const seg = (id: string, price: number, ext: Ext) => add(id, [{ timestamp: t0, value: price }, { timestamp: endTs, value: price }], ext)
    if (trade.initial_sl != null) seg('sl', trade.initial_sl, { kind: 'sl', color: COLORS.sl, label: `SL ${trade.initial_sl.toFixed(digits)}` })
    if (trade.initial_tp != null) seg('tp', trade.initial_tp, { kind: 'tp', color: COLORS.tp, label: `TP ${trade.initial_tp.toFixed(digits)}` })
    for (const d of shown) {
      add(`exit-${d.ticket}`, [{ timestamp: bucketStart(d.time_ms, tf), value: d.price }],
          { kind: 'exit', color: COLORS.exit, label: `EXIT ${d.price.toFixed(digits)} (${d.profit >= 0 ? '+' : '−'}${Math.abs(d.profit).toFixed(2)})` })
    }
    return () => { chart.removeOverlay({ groupId: GROUP }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, key, digits])
  return trade.initial_tp == null
    ? <div className="chart-error ok" role="status" style={{ pointerEvents: 'none' }}>TP tidak diketahui</div>
    : null
}
