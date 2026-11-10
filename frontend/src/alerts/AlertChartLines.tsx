// Garis alert di chart (Tahap 4 T5): oranye `⏰ harga`, abu-abu putus-putus bila akun tidak dipantau.
// Geser dengan pola garis order: pilih dulu (klik) → geser → chip konfirmasi → PUT dengan versi. Overlay sendiri.
import { useCallback, useEffect, useRef, useState } from 'react'
import { registerOverlay, type Chart, type OverlayEvent, type OverlayFigure } from 'klinecharts'
import { ALERT_COLOR, ALERT_COLOR_OFF, alertLinesFor, alertLinesKey, type AlertLine } from './alertLines'
import type { AlertRow } from '../api'
import { Bell, Check, X } from 'lucide-react'
import { IconButton } from '../components/Button'

const NAME = 'tdAlertLine'
const GROUP = 'td-alert'
const CANDLE_PANE = 'candle_pane'
export const CONFIRM_MS = 10_000

interface Ext { label: string; color: string; dashed: boolean; selected: boolean; price: number; digits: number }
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
        { type: 'rect', attrs: { x: 0, y: y - 6, width: bounding.width, height: 12 }, styles: { style: 'fill', color: 'rgba(0,0,0,0)' } },
        { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color: e.color, size: e.selected ? 2 : 1, style: 'dashed', dashedValue: e.dashed ? [2, 4] : [8, 3] } },
        { type: 'text', attrs: { x: 6, y: y - 2, text: e.label, align: 'left', baseline: 'bottom' },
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

interface Move { line: AlertLine; price: number; y: number }

export function AlertLines({ chart, alerts, symbol, monitored, digits, hidden, onMove }: {
  chart: Chart | null; alerts: AlertRow[]; symbol: string; monitored: boolean; digits: number; hidden: boolean
  onMove: (line: AlertLine, price: number) => Promise<string | null>     // null = berhasil, selain itu pesan galat
}) {
  const lines = alertLinesFor(alerts, symbol, monitored)
  const key = alertLinesKey(lines)
  const linesRef = useRef(lines)
  linesRef.current = lines
  const selected = useRef<string | null>(null)
  const [move, setMove] = useState<Move | null>(null)
  const moveRef = useRef<Move | null>(null)
  moveRef.current = move
  const [rebuild, setRebuild] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const ext = useCallback((l: AlertLine, sel: boolean): Ext => ({
    label: `⏰ ${l.price.toFixed(digits)}${l.monitored ? '' : ' (tidak dipantau)'}`,
    color: l.monitored ? ALERT_COLOR : ALERT_COLOR_OFF, dashed: !l.monitored, selected: sel, price: l.price, digits,
  }), [digits])

  useEffect(() => {
    if (!chart || moveRef.current) return
    register()
    chart.removeOverlay({ groupId: GROUP })
    selected.current = null
    const last = chart.getDataList().at(-1)
    if (hidden || !last) return
    const find = (id: string) => linesRef.current.find((l) => l.id === id)
    const set = (l: AlertLine, sel: boolean, price?: number) => chart.overrideOverlay({
      id: l.id, lock: !sel, extendData: ext(l, sel), ...(price !== undefined ? { points: [{ timestamp: last.timestamp, value: price }] } : {}) })
    const onClick = ({ overlay }: OverlayEvent<Ext>) => {
      const l = find(overlay.id)
      if (!l || moveRef.current) return
      const prev = selected.current && find(selected.current)
      if (prev && prev.id !== l.id) set(prev, false)
      selected.current = l.id
      set(l, true)
    }
    const onDeselected = ({ overlay }: OverlayEvent<Ext>) => {
      const l = find(overlay.id)
      if (!l || moveRef.current || selected.current !== l.id) return
      selected.current = null
      set(l, false)
    }
    const onMoveEnd = ({ overlay }: OverlayEvent<Ext>) => {
      const l = find(overlay.id)
      const raw = overlay.points[0]?.value
      if (!l || raw === undefined || selected.current !== l.id) return
      const price = Number(raw.toFixed(digits))
      if (price === l.price || price <= 0) { set(l, true, l.price); return }
      const px = chart.convertToPixel({ timestamp: overlay.points[0]?.timestamp, value: price }, { paneId: CANDLE_PANE }) as { y?: number }
      setMove({ line: l, price, y: px?.y ?? 40 })
    }
    for (const l of linesRef.current) {
      chart.createOverlay({
        name: NAME, groupId: GROUP, id: l.id, paneId: CANDLE_PANE, lock: true, zLevel: 8,
        points: [{ timestamp: last.timestamp, value: l.price }], extendData: ext(l, false),
        onClick: onClick as never, onDeselected: onDeselected as never, onPressedMoveEnd: onMoveEnd as never,
      })
    }
    return () => { chart.removeOverlay({ groupId: GROUP }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, key, hidden, rebuild, digits, ext])

  const close = useCallback((revert: boolean) => {
    const m = moveRef.current
    if (m && revert && chart) chart.overrideOverlay({ id: m.line.id, lock: true, points: [{ timestamp: chart.getDataList().at(-1)?.timestamp ?? 0, value: m.line.price }] })
    selected.current = null
    setMove(null)
    setError('')
    setRebuild((n) => n + 1)
  }, [chart])

  // tanpa ✓ dalam 10 dtk dianggap batal (pola garis order)
  useEffect(() => {
    if (!move || busy) return
    const t = window.setTimeout(() => close(true), CONFIRM_MS)
    return () => window.clearTimeout(t)
  }, [move, busy, close])

  const confirm = async () => {
    const m = moveRef.current
    if (!m) return
    setBusy(true)
    const err = await onMove(m.line, m.price)
    setBusy(false)
    if (err) { setError(err); window.setTimeout(() => close(true), 1500) } else close(false)
  }

  if (!move) return null
  return (
    <div className="line-chip" style={{ top: Math.max(4, move.y - 18) }} role="dialog" aria-label="Konfirmasi geser alert">
      <span><b><Bell size={12} aria-hidden /> Alert</b> → <b>{move.price.toFixed(digits)}</b></span>
      {error ? <span className="error">{error}</span> : <span className="muted small">{busy ? 'Menyimpan…' : 'konfirmasi?'}</span>}
      <IconButton size="sm" className="ok" onClick={() => void confirm()} disabled={busy} aria-label="Konfirmasi geser alert" icon={<Check size={14} aria-hidden />} />
      <IconButton size="sm" className="no" onClick={() => close(true)} disabled={busy} aria-label="Batalkan geser alert" icon={<X size={14} aria-hidden />} />
    </div>
  )
}
