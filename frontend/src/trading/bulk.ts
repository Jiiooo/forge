// Bulk Operations (T11): sasaran dan ringkasan, fungsi murni. Server tetap menghitung ulang dan mengeksekusi irisannya (D1).
import type { BulkActionId, PendingOrder, Position, Side } from '../api'

export interface BulkCtx { symbol?: string; side?: Side }
export interface BulkSpec { action: BulkActionId; symbol?: string; side?: Side }
export type BulkTarget = Position | PendingOrder

export const MAX_BULK_TICKETS = 50

const ORDER_ACTIONS: BulkActionId[] = ['delete_all', 'delete_limit', 'delete_stop', 'delete_stop_limit']
export const isOrderAction = (a: BulkActionId) => ORDER_ACTIONS.includes(a)

export const pnl = (p: Position) => p.profit + p.swap

function matches(spec: BulkSpec, it: BulkTarget): boolean {
  switch (spec.action) {
    case 'close_all': case 'delete_all': return true
    case 'close_profit': return pnl(it as Position) > 0
    case 'close_loss': return pnl(it as Position) < 0
    case 'close_side': return it.side === spec.side
    case 'close_symbol': case 'close_by': return it.symbol === spec.symbol
    case 'close_symbol_side': return it.symbol === spec.symbol && it.side === spec.side
    case 'delete_limit': return (it as PendingOrder).type === 'limit'
    case 'delete_stop': return (it as PendingOrder).type === 'stop'
    case 'delete_stop_limit': return (it as PendingOrder).type === 'stop_limit'
  }
}

/** Sasaran non-bot (D8) dan jumlah yang dikecualikan karena milik bot. */
export function bulkTargets(spec: BulkSpec, positions: Position[], orders: PendingOrder[]): { targets: BulkTarget[]; botExcluded: number } {
  const pool: BulkTarget[] = isOrderAction(spec.action) ? orders : positions
  const hits = pool.filter((it) => matches(spec, it))
  const targets = hits.filter((it) => !it.bot)
  return { targets, botExcluded: hits.length - targets.length }
}

/** Jumlah pasangan buy↔sell untuk Close by (tertua dulu; volume sisa dipakai pasangan berikutnya). */
export function closeByPairs(positions: Position[]): number {
  const buys = positions.filter((p) => p.side === 'buy').sort((a, b) => a.time_ms - b.time_ms).map((p) => p.volume)
  const sells = positions.filter((p) => p.side === 'sell').sort((a, b) => a.time_ms - b.time_ms).map((p) => p.volume)
  let bi = 0, si = 0, n = 0
  while (bi < buys.length && si < sells.length) {
    n++
    const v = Math.min(buys[bi], sells[si])
    buys[bi] = +(buys[bi] - v).toFixed(8); sells[si] = +(sells[si] - v).toFixed(8)
    if (buys[bi] <= 1e-9) bi++
    if (sells[si] <= 1e-9) si++
  }
  return n
}

export interface BulkSummary { count: number; symbols: string[]; lots: number; pnl: number }
export function summarize(targets: BulkTarget[]): BulkSummary {
  const symbols = [...new Set(targets.map((t) => t.symbol))]
  const lots = +targets.reduce((a, t) => a + t.volume, 0).toFixed(8)
  const total = targets.reduce((a, t) => a + ('profit' in t ? pnl(t) : 0), 0)
  return { count: targets.length, symbols, lots, pnl: +total.toFixed(2) }
}

export interface BulkMenuItem {
  id: string; label: string; spec?: BulkSpec; count?: number; disabled?: boolean; reason?: string; sep?: boolean; submenu?: BulkMenuItem[]
}

/** Isi menu seperti MT5 Bulk Operations; tiap item membawa jumlah sasaran, nonaktif bila 0. */
export function bulkMenuItems(positions: Position[], orders: PendingOrder[], ctx: BulkCtx, opts: { hedging: boolean; lock?: string; display?: (s: string) => string }): BulkMenuItem[] {
  const show = opts.display ?? ((s: string) => s)
  const item = (id: string, label: string, spec: BulkSpec): BulkMenuItem => {
    const { targets } = bulkTargets(spec, positions, orders)
    const count = spec.action === 'close_by' ? closeByPairs(targets as Position[]) : targets.length
    return { id, label: `${label} (${count})`, spec, count, disabled: !!opts.lock || count === 0, reason: opts.lock }
  }
  const items: BulkMenuItem[] = [
    item('close_all', 'Tutup semua posisi', { action: 'close_all' }),
    item('close_profit', 'Tutup yang untung', { action: 'close_profit' }),
    item('close_loss', 'Tutup yang rugi', { action: 'close_loss' }),
    item('close_buy', 'Tutup semua Buy', { action: 'close_side', side: 'buy' }),
    item('close_sell', 'Tutup semua Sell', { action: 'close_side', side: 'sell' }),
  ]
  if (ctx.symbol) {
    const s = ctx.symbol, name = show(s)
    const sub: BulkMenuItem[] = [
      item('close_symbol', `Tutup posisi ${name}`, { action: 'close_symbol', symbol: s }),
      item('close_symbol_buy', `Tutup Buy ${name}`, { action: 'close_symbol_side', symbol: s, side: 'buy' }),
      item('close_symbol_sell', `Tutup Sell ${name}`, { action: 'close_symbol_side', symbol: s, side: 'sell' }),
    ]
    if (opts.hedging) sub.push(item('close_by', `Close by ${name}`, { action: 'close_by', symbol: s }))
    items.push({ id: 'sym', label: `Simbol ${name}`, submenu: sub, sep: true })
  }
  items.push({
    id: 'orders', label: 'Hapus pending order', sep: true, submenu: [
      item('delete_all', 'Semua order', { action: 'delete_all' }),
      item('delete_limit', 'Limit', { action: 'delete_limit' }),
      item('delete_stop', 'Stop', { action: 'delete_stop' }),
      item('delete_stop_limit', 'Stop Limit', { action: 'delete_stop_limit' }),
    ],
  })
  return items
}

export function actionTitle(spec: BulkSpec, display: (s: string) => string = (s) => s): string {
  const sym = spec.symbol ? display(spec.symbol) : ''
  const side = spec.side ? spec.side.toUpperCase() : ''
  switch (spec.action) {
    case 'close_all': return 'Tutup semua posisi'
    case 'close_profit': return 'Tutup semua posisi yang untung'
    case 'close_loss': return 'Tutup semua posisi yang rugi'
    case 'close_side': return `Tutup semua posisi ${side}`
    case 'close_symbol': return `Tutup semua posisi ${sym}`
    case 'close_symbol_side': return `Tutup posisi ${side} ${sym}`
    case 'close_by': return `Close by ${sym}`
    case 'delete_all': return 'Hapus semua pending order'
    case 'delete_limit': return 'Hapus semua order Limit'
    case 'delete_stop': return 'Hapus semua order Stop'
    case 'delete_stop_limit': return 'Hapus semua order Stop Limit'
  }
}
