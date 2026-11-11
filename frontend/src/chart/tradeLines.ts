// Garis entry/SL/TP di chart (Tahap 2, desain "Pengaman wajib" 7 + R3-13).
// Bagian murni (daftar garis, request modify) terpisah dari overlay KLineChart agar bisa dites tanpa kanvas.
import { registerOverlay, type OverlayFigure } from 'klinecharts'
import type { CommandKind, PendingOrder, Position, Side } from '../api'

export const OVERLAY_NAME = 'tdTradeLine'
export const GROUP_ID = 'td-trade'
export const CONFIRM_TIMEOUT_MS = 10_000   // tanpa ✓ dalam 10 dtk, garis kembali
export const LONG_PRESS_MS = 500           // HP: tekan lama untuk masuk mode edit

export type LineKind = 'entry' | 'sl' | 'tp'

export interface TradeLine {
  id: string
  owner: 'position' | 'order'
  kind: LineKind
  ticket: number
  symbol: string
  side: Side
  volume: number
  price: number
  openPrice: number
  draggable: boolean
  label: string
}

export const LINE_COLORS: Record<LineKind, string> = { entry: '#787b86', sl: '#f23645', tp: '#089981' }

/** Garis untuk simbol yang tampil. Entry posisi terbuka tidak bisa digeser (R3-13); entry pending order bisa. */
export function linesFor(positions: Position[], orders: PendingOrder[], symbol: string, digits: number): TradeLine[] {
  const out: TradeLine[] = []
  const f = (v: number) => v.toFixed(digits)
  for (const p of positions) {
    if (p.symbol !== symbol) continue
    const base = { owner: 'position' as const, ticket: p.ticket, symbol: p.symbol, side: p.side, volume: p.volume, openPrice: p.price_open }
    out.push({ ...base, id: `p${p.ticket}-entry`, kind: 'entry', price: p.price_open, draggable: false,
               label: `${p.side.toUpperCase()} ${p.volume} @ ${f(p.price_open)}` })
    if (p.sl) out.push({ ...base, id: `p${p.ticket}-sl`, kind: 'sl', price: p.sl, draggable: true, label: `SL #${p.ticket}` })
    if (p.tp) out.push({ ...base, id: `p${p.ticket}-tp`, kind: 'tp', price: p.tp, draggable: true, label: `TP #${p.ticket}` })
  }
  for (const o of orders) {
    if (o.symbol !== symbol || o.type === 'other' || o.type === 'stop_limit') continue
    const base = { owner: 'order' as const, ticket: o.ticket, symbol: o.symbol, side: o.side, volume: o.volume, openPrice: o.price_open }
    out.push({ ...base, id: `o${o.ticket}-entry`, kind: 'entry', price: o.price_open, draggable: true,
               label: `${o.side.toUpperCase()} ${o.type.toUpperCase()} ${o.volume} @ ${f(o.price_open)}` })
    if (o.sl) out.push({ ...base, id: `o${o.ticket}-sl`, kind: 'sl', price: o.sl, draggable: true, label: `SL #${o.ticket}` })
    if (o.tp) out.push({ ...base, id: `o${o.ticket}-tp`, kind: 'tp', price: o.tp, draggable: true, label: `TP #${o.ticket}` })
  }
  return out
}

/** Kunci geometri: overlay hanya dibangun ulang bila tiket/harga berubah, bukan setiap tick P/L. */
export const linesKey = (lines: TradeLine[]) => lines.map((l) => `${l.id}:${l.price}:${l.draggable}`).join('|')

/** Satu konfirmasi = satu perintah modify. SL/TP lain dan harga order dipertahankan dari keadaan sekarang. */
export function modifyRequest(line: TradeLine, newPrice: number, positions: Position[], orders: PendingOrder[]):
    { kind: CommandKind; request: Record<string, unknown> } | null {
  if (!line.draggable) return null
  if (line.owner === 'position') {
    const p = positions.find((x) => x.ticket === line.ticket)
    if (!p || line.kind === 'entry') return null
    return { kind: 'modify_sltp', request: { symbol: p.symbol, side: p.side, ticket: p.ticket,
      sl: line.kind === 'sl' ? newPrice : p.sl, tp: line.kind === 'tp' ? newPrice : p.tp } }
  }
  const o = orders.find((x) => x.ticket === line.ticket)
  if (!o) return null
  return { kind: 'modify_pending', request: { symbol: o.symbol, side: o.side, ticket: o.ticket,
    price: line.kind === 'entry' ? newPrice : o.price_open,
    sl: line.kind === 'sl' ? newPrice : o.sl, tp: line.kind === 'tp' ? newPrice : o.tp } }
}

/** Arah P/L di level baru: untung bila harga bergerak searah posisi dari harga buka. */
export function plSign(side: Side, openPrice: number, level: number): 1 | -1 | 0 {
  const d = (level - openPrice) * (side === 'buy' ? 1 : -1)
  return d > 0 ? 1 : d < 0 ? -1 : 0
}

export interface LineExtend extends TradeLine { selected: boolean; digits: number }

let registered = false
/** Overlay garis harga: garis penuh + label kiri + label harga di sumbu Y. Geser dibatalkan bila garis belum dipilih. */
export function registerTradeLineOverlay() {
  if (registered) return
  registered = true
  registerOverlay<LineExtend>({
    name: OVERLAY_NAME,
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      const e = overlay.extendData
      const y = coordinates[0]?.y
      if (!e || y === undefined) return []
      const color = LINE_COLORS[e.kind]
      const figs: OverlayFigure[] = [
        // area klik transparen ±6 px: garis 1 px sulit dikenai mouse/jari
        { type: 'rect', attrs: { x: 0, y: y - 6, width: bounding.width, height: 12 },
          styles: { style: 'fill', color: 'rgba(0,0,0,0)' } },
        { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color, size: e.selected ? 2 : 1, style: e.kind === 'entry' ? 'solid' : 'dashed', dashedValue: [4, 3] } },
        { type: 'text', attrs: { x: 6, y: y - 2, text: e.draggable ? e.label : `${e.label} 🔒`, align: 'left', baseline: 'bottom' },
          styles: { color: '#fff', backgroundColor: color, size: 11, paddingLeft: 4, paddingRight: 4, paddingTop: 2,
                    paddingBottom: 2, borderRadius: 2 } },
      ]
      return figs
    },
    createYAxisFigures: ({ coordinates, bounding, overlay }) => {
      const e = overlay.extendData
      const y = coordinates[0]?.y
      const v = overlay.points[0]?.value
      if (!e || y === undefined || v === undefined) return []
      return [{ type: 'text', attrs: { x: 0, y, text: v.toFixed(e.digits), align: 'left', baseline: 'middle' },
                styles: { color: '#fff', backgroundColor: LINE_COLORS[e.kind], size: 11, paddingLeft: 4, paddingRight: 4,
                          paddingTop: 2, paddingBottom: 2, borderRadius: 2 }, ignoreEvent: true, key: String(bounding.width) }]
    },
    performEventPressedMove: ({ points, performPoint }) => {
      // waktu tetap (garis horizontal); harga hanya boleh berubah bila garis sudah dipilih dan boleh digeser
      const cur = points[0]
      if (cur) performPoint.timestamp = cur.timestamp
    },
  })
}
