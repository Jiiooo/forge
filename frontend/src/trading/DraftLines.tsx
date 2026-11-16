// Garis draf order di chart aktif (Tahap 11 T14A-3): entry pending / SL / TP dari isian panel order, bisa digeser.
// Menggeser HANYA mengubah isian panel lewat onMove; komponen ini tidak mengimpor atau memanggil sendCommand.
// Terpisah dari garis posisi nyata (tradeLines.ts): overlay `tdDraftLine`, grup `td-draft`, putus-putus, label "DRAF".
import { useEffect, useRef } from 'react'
import { registerOverlay, type Chart, type OverlayEvent, type OverlayFigure } from 'klinecharts'

const NAME = 'tdDraftLine'
const GROUP = 'td-draft'
const CANDLE_PANE = 'candle_pane'

export type DraftKind = 'entry' | 'sl' | 'tp'
export interface DraftLine { kind: DraftKind; price: number; label: string }
export const DRAFT_COLORS: Record<DraftKind, string> = { entry: '#b39ddb', sl: '#ef5350', tp: '#26a69a' }

interface Ext { label: string; color: string; price: number; digits: number }
let registered = false
function register() {
  if (registered) return
  registered = true
  registerOverlay<Ext>({
    name: NAME, totalStep: 2, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const e = overlay.extendData
      const y = coordinates[0]?.y
      if (!e || y === undefined) return []
      return [
        { type: 'rect', attrs: { x: 0, y: y - 7, width: bounding.width, height: 14 }, styles: { style: 'fill', color: 'rgba(0,0,0,0)' } },
        { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color: e.color, size: 1, style: 'dashed', dashedValue: [6, 4] } },
        { type: 'text', attrs: { x: bounding.width * 0.35, y: y - 2, text: e.label, align: 'left', baseline: 'bottom' },
          styles: { color: '#fff', backgroundColor: e.color, size: 11, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 2 } },
      ] as OverlayFigure[]
    },
    createYAxisFigures: ({ coordinates, overlay }) => {
      const e = overlay.extendData
      const y = coordinates[0]?.y
      if (!e || y === undefined) return []
      return [{ type: 'text', attrs: { x: 0, y, text: e.price.toFixed(e.digits), align: 'left', baseline: 'middle' },
                styles: { color: '#fff', backgroundColor: e.color, size: 11, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 2 },
                ignoreEvent: true }] as OverlayFigure[]
    },
    performEventPressedMove: ({ points, performPoint }) => { const cur = points[0]; if (cur) performPoint.timestamp = cur.timestamp },
  })
}

/** hidden = replay; locked = alat gambar aktif (F5): garis tampil tetapi tidak bisa digeser. */
export function DraftLines({ chart, lines, digits, hidden, locked, onMove }: {
  chart: Chart | null; lines: DraftLine[]; digits: number; hidden: boolean; locked: boolean
  onMove: (kind: DraftKind, price: number) => void
}) {
  const key = lines.map((l) => `${l.kind}:${l.price}:${l.label}`).join('|')
  const linesRef = useRef(lines)
  linesRef.current = lines
  const onMoveRef = useRef(onMove)
  onMoveRef.current = onMove

  useEffect(() => {
    if (!chart) return
    register()
    chart.removeOverlay({ groupId: GROUP })
    const last = chart.getDataList().at(-1)
    if (hidden || !last) return
    const onMoveEnd = ({ overlay }: OverlayEvent<Ext>) => {
      const kind = overlay.id.replace('draft-', '') as DraftKind
      const raw = overlay.points[0]?.value
      const cur = linesRef.current.find((l) => l.kind === kind)
      if (raw === undefined || !cur) return
      const price = Number(raw.toFixed(digits))
      if (price <= 0 || price === cur.price) {
        chart.overrideOverlay({ id: overlay.id, points: [{ timestamp: last.timestamp, value: cur.price }] })
        return
      }
      onMoveRef.current(kind, price)
    }
    for (const l of linesRef.current) {
      chart.createOverlay({
        name: NAME, groupId: GROUP, id: `draft-${l.kind}`, paneId: CANDLE_PANE, lock: locked, zLevel: 7,
        points: [{ timestamp: last.timestamp, value: l.price }],
        extendData: { label: l.label, color: DRAFT_COLORS[l.kind], price: l.price, digits },
        onPressedMoveEnd: onMoveEnd as never,
      })
    }
    return () => { chart.removeOverlay({ groupId: GROUP }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, key, hidden, locked, digits])
  return null
}
