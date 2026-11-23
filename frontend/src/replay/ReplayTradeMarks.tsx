// Penanda "Replay trade ini" (D14): panah entry, tanda x exit (tersembunyi sampai kursor lewat), segmen SL/TP.
// Overlay terkunci `tdReplayTrade`, hanya gambar; tidak ada jalur order.
import { useEffect } from 'react'
import { registerOverlay, type Chart, type OverlayFigure } from 'klinecharts'
import type { Tf, JournalTrade } from '../api'
import { bucketStart, tfMs } from './controller'
import { exitDeals, visibleExits, sltpSegments, type TradeDeal, type SltpRow } from './replayTrade'

const NAME = 'tdReplayTrade'
const GROUP = 'td-replay-trade'
const CANDLE_PANE = 'candle_pane'

interface Ext { kind: 'entry' | 'exit' | 'sl' | 'tp'; label: string; color: string; x2?: number; up?: boolean; dashed?: boolean; noLabel?: boolean; mark?: boolean }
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
      const figs: OverlayFigure[] = [{ type: 'line', attrs: { coordinates: [{ x: c.x, y: c.y }, { x: x2, y: c.y }] },
        styles: e.dashed ? { color: e.color, size: 1, style: 'dashed', dashedValue: [4, 3] } : { color: e.color, size: 1 } } as OverlayFigure]
      if (e.mark) figs.push({ type: 'circle', attrs: { x: c.x, y: c.y, r: 3 }, styles: { style: 'fill', color: e.color } } as OverlayFigure)
      if (!e.noLabel) figs.push({ ...text, attrs: { ...text.attrs, x: x2 + 4 } } as OverlayFigure)
      return figs
    },
  })
}

const COLORS = { buy: '#2962ff', sell: '#f23645', exit: '#e0a800', sl: '#f23645', tp: '#089981' }

export function ReplayTradeMarks({ chart, trade, deals, sltp, tf, cursorTime, digits, offsetMs = 0 }: {
  chart: Chart | null; trade: JournalTrade; deals: TradeDeal[]; sltp?: SltpRow[]; tf: Tf; cursorTime: number | null; digits: number; offsetMs?: number
}) {
  const shown = visibleExits(deals, cursorTime)
  const segs = cursorTime === null || trade.open_ms === null ? [] : sltpSegments(sltp ?? [], trade.open_ms, (exitDeals(deals).at(-1)?.time_ms) ?? Infinity, cursorTime, { sl: trade.initial_sl, tp: trade.initial_tp ?? null })
  const segKey = segs.map((g) => `${g.kind}${g.from}-${g.to}@${g.price}`).join('|')
  const key = `${trade.position_id}:${trade.seq}:${tf}:${offsetMs}:${shown.map((d) => d.ticket).join(',')}:${cursorTime !== null}:${segKey}`
  useEffect(() => {
    if (!chart || cursorTime === null || trade.open_ms === null) return
    register()
    chart.removeOverlay({ groupId: GROUP })
    const t0 = bucketStart(trade.open_ms, tf, offsetMs)
    const buy = trade.side === 'buy'
    const add = (id: string, pts: { timestamp: number; value: number }[], ext: Ext) =>
      chart.createOverlay({ name: NAME, groupId: GROUP, id, paneId: CANDLE_PANE, lock: true, zLevel: 9, points: pts, extendData: ext })
    add('entry', [{ timestamp: t0, value: trade.open_price }],
        { kind: 'entry', up: buy, color: buy ? COLORS.buy : COLORS.sell, label: `ENTRY ${buy ? 'BUY' : 'SELL'} ${trade.open_price.toFixed(digits)}` })
    // segmen SL/TP bertangga (D10): hanya perubahan <= kursor; ujung terakhir = min(kursor, exit)
    const hasHist = (sltp?.length ?? 0) > 0
    const rest = (n: number, kind: string) => segs.filter((g) => g.kind === kind).length - 1 === n
    const counter = { sl: 0, tp: 0 }
    for (const g of segs) {
      const n = counter[g.kind]++
      const lastOne = rest(n, g.kind)
      const fromTs = bucketStart(g.from, tf, offsetMs), toTs = Math.max(bucketStart(g.to, tf, offsetMs), fromTs + (lastOne ? 3 * tfMs(tf) : 0))
      add(`${g.kind}-${n}`, [{ timestamp: fromTs, value: g.price }, { timestamp: toTs, value: g.price }],
          { kind: g.kind, color: COLORS[g.kind], dashed: !g.exact || !hasHist, noLabel: !lastOne, mark: g.changed,
            label: `${g.kind.toUpperCase()} ${g.price.toFixed(digits)}` })
    }
    for (const d of shown) {
      add(`exit-${d.ticket}`, [{ timestamp: bucketStart(d.time_ms, tf, offsetMs), value: d.price }],
          { kind: 'exit', color: COLORS.exit, label: `EXIT ${d.price.toFixed(digits)} (${d.profit >= 0 ? '+' : '−'}${Math.abs(d.profit).toFixed(2)})` })
    }
    return () => { chart.removeOverlay({ groupId: GROUP }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, key, digits])
  return trade.initial_tp == null
    ? <div className="chart-error ok" role="status" style={{ pointerEvents: 'none' }}>TP tidak diketahui</div>
    : null
}
