// Garis posisi simulasi di chart (Tahap 4 T4): overlay sendiri, bukan jalur garis order nyata; tidak bisa digeser.
import { useEffect } from 'react'
import { registerOverlay, type Chart, type OverlayFigure } from 'klinecharts'
import type { SimPosView } from './useReplay'
import { fmtMoney } from './useReplay'

const NAME = 'tdReplayLine'
const GROUP = 'td-replay'
const CANDLE_PANE = 'candle_pane'

interface Ext { label: string; color: string; dashed: boolean }
let registered = false
function register() {
  if (registered) return
  registered = true
  registerOverlay<Ext>({
    name: NAME, totalStep: 2, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const e = overlay.extendData
      const y = coordinates[0]?.y
      if (!e || y === undefined) return []
      return [
        { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color: e.color, size: 1, style: e.dashed ? 'dashed' : 'solid', dashedValue: [4, 3] } },
        { type: 'text', attrs: { x: bounding.width - 6, y: y - 2, text: e.label, align: 'right', baseline: 'bottom' },
          styles: { color: '#fff', backgroundColor: e.color, size: 11, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2,
                    borderRadius: 2 } },
      ] as OverlayFigure[]
    },
  })
}

export const SIM_COLORS = { buy: '#2962ff', sell: '#f23645', sl: '#f23645', tp: '#089981' }

export function ReplayLines({ chart, positions, currency, digits }: { chart: Chart | null; positions: SimPosView[]; currency: string; digits: number }) {
  const key = positions.map((p) => `${p.id}:${p.open}:${p.sl}:${p.tp}:${p.pl.toFixed(2)}`).join('|')
  useEffect(() => {
    if (!chart) return
    register()
    chart.removeOverlay({ groupId: GROUP })
    const last = chart.getDataList().at(-1)
    if (!last) return
    const add = (id: string, price: number, label: string, color: string, dashed: boolean) =>
      chart.createOverlay({ name: NAME, groupId: GROUP, id, paneId: CANDLE_PANE, lock: true, zLevel: 9,
                            points: [{ timestamp: last.timestamp, value: price }], extendData: { label, color, dashed } })
    for (const p of positions) {
      add(`${p.id}-e`, p.open, `REPLAY ${p.side.toUpperCase()} ${p.lot} @ ${p.open.toFixed(digits)} ${fmtMoney(p.pl)} ${currency}`.trim(), SIM_COLORS[p.side], false)
      if (p.sl !== undefined) add(`${p.id}-sl`, p.sl, `REPLAY SL ${p.sl.toFixed(digits)}`, SIM_COLORS.sl, true)
      if (p.tp !== undefined) add(`${p.id}-tp`, p.tp, `REPLAY TP ${p.tp.toFixed(digits)}`, SIM_COLORS.tp, true)
    }
    return () => { chart.removeOverlay({ groupId: GROUP }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, key, currency, digits])
  return null
}
