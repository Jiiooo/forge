// Long/Short position (3 titik): entry (waktu mulai + harga), stop (harga), target (harga + waktu akhir = lebar kotak).
import { alpha, fillPolygon, label, line, type Ctx, type Figure, type Px } from './common'

export interface PositionStats {
  side: 'buy' | 'sell'
  entry: number
  stop: number
  target: number
  rr: number | null        // reward:risk; null bila stop = entry
  valid: boolean           // long: stop < entry < target; short: kebalikan
}

export function positionStats(side: 'buy' | 'sell', entry: number, stop: number, target: number): PositionStats {
  const risk = Math.abs(entry - stop)
  const reward = Math.abs(target - entry)
  const valid = side === 'buy' ? stop < entry && target > entry : stop > entry && target < entry
  return { side, entry, stop, target, rr: risk > 0 ? reward / risk : null, valid }
}

const UP = '#089981', DOWN = '#f23645'

export function longShort(side: 'buy' | 'sell', P: Px[], values: number[], ctx: Ctx, extra = ''): Figure[] {
  if (P.length < 2) return []
  const e = P[0]
  const stopY = P[1].y
  const targetY = P.length > 2 ? P[2].y : e.y
  const x1 = P.length > 2 ? Math.max(P[2].x, e.x + 20) : e.x + 120
  const s = positionStats(side, values[0], values[1], values[2] ?? values[0])
  const pct = (v: number) => `${(((v - s.entry) / s.entry) * 100).toFixed(2)}%`
  const figs: Figure[] = [
    fillPolygon([{ x: e.x, y: e.y }, { x: x1, y: e.y }, { x: x1, y: stopY }, { x: e.x, y: stopY }], alpha(DOWN, 0.18)),
  ]
  if (P.length > 2) figs.push(fillPolygon([{ x: e.x, y: e.y }, { x: x1, y: e.y }, { x: x1, y: targetY }, { x: e.x, y: targetY }], alpha(UP, 0.18)))
  figs.push(line([{ x: e.x, y: e.y }, { x: x1, y: e.y }], '#787b86'))
  const mid = (e.x + x1) / 2
  figs.push(label(mid, stopY + (stopY > e.y ? 14 : -2), `Stop ${s.stop.toFixed(ctx.digits)} (${pct(s.stop)})`, '#fff',
                  { align: 'center', bg: DOWN }))
  if (P.length > 2) {
    figs.push(label(mid, targetY + (targetY > e.y ? 14 : -2), `Target ${s.target.toFixed(ctx.digits)} (${pct(s.target)})`, '#fff',
                    { align: 'center', bg: UP }))
    const rr = s.rr === null ? '—' : s.rr.toFixed(2)
    const text = s.valid ? `${side === 'buy' ? 'LONG' : 'SHORT'} · R:R ${rr}${extra ? ' · ' + extra : ''}` : 'Posisi tidak valid (SL/TP di sisi salah)'
    figs.push(label(mid, e.y - 2, text, '#fff', { align: 'center', bg: s.valid ? '#2a2e39' : DOWN }))
  }
  return figs
}
