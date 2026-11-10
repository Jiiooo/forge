import { useEffect, useState } from 'react'
import { CONFIRM_TIMEOUT_MS, type TradeLine } from './tradeLines'
import { Check, X } from 'lucide-react'
import { IconButton } from '../components/Button'

export interface PendingMove {
  line: TradeLine
  price: number
  y: number
  pl: string        // P/L di level baru, sudah diformat ('…' selama dihitung)
}

const KIND_LABEL = { entry: 'Entry', sl: 'SL', tp: 'TP' } as const

/** Chip ✓/✕ setelah garis dilepas. Tanpa ✓ dalam 10 dtk dianggap batal (desain "Pengaman wajib" 7). */
export function TradeLineChip({ move, digits, busy, error, onConfirm, onCancel }: {
  move: PendingMove
  digits: number
  busy: boolean
  error: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const [left, setLeft] = useState(Math.ceil(CONFIRM_TIMEOUT_MS / 1000))

  useEffect(() => {
    if (busy) return
    const started = Date.now()
    const t = window.setInterval(() => {
      const rest = CONFIRM_TIMEOUT_MS - (Date.now() - started)
      if (rest <= 0) { window.clearInterval(t); onCancel() } else setLeft(Math.ceil(rest / 1000))
    }, 250)
    return () => window.clearInterval(t)
  }, [busy, onCancel, move])

  return (
    <div className="line-chip" style={{ top: Math.max(4, move.y - 18) }} role="dialog" aria-label="Konfirmasi ubah garis">
      <span><b>{KIND_LABEL[move.line.kind]}</b> #{move.line.ticket} → <b>{move.price.toFixed(digits)}</b></span>
      <span className="muted">P/L {move.pl}</span>
      {error ? <span className="error">{error}</span> : <span className="muted small">{busy ? 'Mengirim…' : `${left} dtk`}</span>}
      <IconButton size="sm" className="ok" onClick={onConfirm} disabled={busy} aria-label="Konfirmasi ubah" icon={<Check size={14} aria-hidden />} />
      <IconButton size="sm" className="no" onClick={onCancel} disabled={busy} aria-label="Batalkan ubah" icon={<X size={14} aria-hidden />} />
    </div>
  )
}
