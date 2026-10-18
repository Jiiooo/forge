// Long/Short → draf order (rencana §5): entry dekat harga sekarang (≤ spread) → market; selain itu limit/stop sesuai sisi.
import type { OrderType, Side } from '../api'
import type { Draft } from '../trading/validate'
import { positionStats } from './geometry/projection'
import type { Drawing } from './store'

export const POSITION_TOOLS = new Set(['long', 'short'])
export const sideOf = (tool: string): Side => (tool === 'short' ? 'sell' : 'buy')

export function orderTypeFor(side: Side, entry: number, bid: number, ask: number): OrderType {
  const spread = Math.max(ask - bid, 0)
  const ref = side === 'buy' ? ask : bid
  if (Math.abs(entry - ref) <= spread) return 'market'
  if (side === 'buy') return entry < ask ? 'limit' : 'stop'
  return entry > bid ? 'limit' : 'stop'
}

const round = (v: number, digits: number) => Number(v.toFixed(digits))

/** Draf dari gambar Long/Short; null + alasan bila gambar belum lengkap atau sisinya salah. */
export function draftFromPosition(d: Pick<Drawing, 'tool' | 'points'>, volume: number, bid: number, ask: number,
                                  digits: number): { draft: Draft | null; error: string } {
  if (d.points.length < 3) return { draft: null, error: 'Gambar belum lengkap (entry, stop, target)' }
  const side = sideOf(d.tool)
  const [entry, stop, target] = d.points.map((q) => round(q.p, digits))
  if (!positionStats(side, entry, stop, target).valid) return { draft: null, error: 'Stop/target berada di sisi yang salah' }
  const type = orderTypeFor(side, entry, bid, ask)
  return { draft: { side, type, volume, price: type === 'market' ? undefined : entry, sl: stop, tp: target }, error: '' }
}
