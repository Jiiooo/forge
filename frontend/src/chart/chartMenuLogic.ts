// Logika murni menu klik kanan chart (T10-1). Tidak ada pemanggilan order di sini:
// aksi order hanya menghasilkan prefill untuk panel order (lihat OrderPanel `prefill`).
import type { Chart } from 'klinecharts'
import type { OrderType, Side } from '../api'

export const CANDLE_PANE = 'candle_pane'

/** Reset tampilan chart (dipakai tombol Zoom → Reset di DrawingToolbar, menu klik kanan, dan Alt+R). */
export function resetChartView(chart: Chart | null | undefined) {
  chart?.setBarSpace(10)
  chart?.scrollToRealTime()
}

/** Harga di piksel (x,y relatif ke elemen chart); null bila di luar area utama candle pane (sub-pane, sumbu). */
export function priceAt(chart: Chart, x: number, y: number, digits: number): number | null {
  const b = chart.getSize(CANDLE_PANE, 'main')
  if (!b || x < b.left || x > b.left + b.width || y < b.top || y > b.top + b.height) return null
  const r = chart.convertFromPixel([{ x, y }], { paneId: CANDLE_PANE }) as Array<{ value?: number }> | { value?: number }
  const v = (Array.isArray(r) ? r[0] : r)?.value
  if (v == null || !Number.isFinite(v)) return null
  return Number(v.toFixed(digits))
}

// Penanda "klik kanan ini milik overlay (gambar)": overlay.onRightClick jalan di mousedown, event contextmenu menyusul.
let overlayHitAt = -Infinity
export const markOverlayRightClick = () => { overlayHitAt = performance.now() }
export const overlayRightClickRecent = (now = performance.now()) => now - overlayHitAt < 600

export interface OrderChoice { side: Side; type: Exclude<OrderType, 'market'>; label: string }

/** Pilihan order dari harga kursor, seperti TradingView: di atas ask = Sell limit/Buy stop, di bawah bid = Buy limit/Sell stop. */
export function orderChoices(price: number, bid: number | null, ask: number | null): OrderChoice[] {
  if (bid == null || ask == null) return []
  if (price > ask) return [{ side: 'sell', type: 'limit', label: 'Sell limit' }, { side: 'buy', type: 'stop', label: 'Buy stop' }]
  if (price < bid) return [{ side: 'buy', type: 'limit', label: 'Buy limit' }, { side: 'sell', type: 'stop', label: 'Sell stop' }]
  return []
}

export interface MenuItem {
  id: string
  label: string
  shortcut?: string
  disabled?: boolean
  reason?: string
  sep?: boolean                 // garis pemisah sebelum item
  choice?: OrderChoice
  submenu?: MenuItem[]
}

export interface MenuCtx {
  price: number
  digits: number
  bid: number | null
  ask: number | null
  drawingCount: number
  indicatorCount: number
  orderLock?: string            // alasan item order nonaktif (replay, belum siap, akun terkunci)
  replaying: boolean
  templates: Array<{ id: string; label: string; isDefault: boolean }>
}

export function menuItems(c: MenuCtx): MenuItem[] {
  const p = c.price.toFixed(c.digits)
  const items: MenuItem[] = [
    { id: 'reset', label: 'Reset tampilan chart', shortcut: 'Alt+R' },
    { id: 'copy', label: `Salin harga ${p}` },
    { id: 'alert', label: `Tambah alert di ${p}…`, shortcut: 'Alt+A', disabled: c.replaying, reason: c.replaying ? 'Chart sedang replay' : undefined },
  ]
  const choices = orderChoices(c.price, c.bid, c.ask)
  const reason = c.orderLock ?? (c.bid == null || c.ask == null ? 'Menunggu harga' : choices.length ? undefined : 'Harga di antara bid dan ask')
  if (choices.length && !reason) {
    choices.forEach((ch, i) => items.push({ id: `order-${ch.side}-${ch.type}`, label: `${ch.label} @ ${p}`, choice: ch, sep: i === 0 }))
  } else {
    items.push({ id: 'order-none', label: 'Order dari chart', disabled: true, reason, sep: true })
  }
  items.push({
    id: 'templates', label: 'Template gambar', sep: true,
    submenu: c.templates.length
      ? c.templates.map((t) => ({ id: `tpl:${t.id}`, label: `${t.label}${t.isDefault ? ' ✓ bawaan' : ''}` }))
      : [{ id: 'tpl-none', label: 'Belum ada template', disabled: true, reason: 'Buat dari properti gambar' }],
  })
  items.push(
    { id: 'rm-drawings', label: `Hapus ${c.drawingCount} gambar…`, disabled: c.drawingCount === 0, sep: true },
    { id: 'rm-indicators', label: `Hapus ${c.indicatorCount} indikator…`, disabled: c.indicatorCount === 0 },
    { id: 'settings', label: 'Pengaturan chart…', sep: true },
  )
  return items
}
