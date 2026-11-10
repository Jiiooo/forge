import type { ReactNode } from 'react'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'

export interface ConfirmRow { label: string; value: ReactNode }

/** Konfirmasi sebelum order baru dan sebelum tutup/batal (desain). Tombol kirim terkunci selama permintaan berjalan. */
export function ConfirmDialog({ title, rows, confirmLabel, tone, busy, error, onConfirm, onClose, children }: {
  title: string
  rows: ConfirmRow[]
  confirmLabel: string
  tone: 'buy' | 'sell' | 'neutral'
  busy: boolean
  error?: string
  onConfirm: () => void
  onClose: () => void
  children?: ReactNode
}) {
  return (
    <Modal title={title} onClose={busy ? () => {} : onClose}>
      <div className="kv">
        {rows.map((r) => <div key={r.label}><span className="muted">{r.label}</span><b>{r.value}</b></div>)}
      </div>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="confirm-actions">
        <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>Batal</Button>
        <Button variant={tone === 'sell' ? 'danger' : tone === 'buy' ? 'buy' : 'primary'} size="sm" onClick={onConfirm} disabled={busy}>{busy ? 'Mengirim…' : confirmLabel}</Button>
      </div>
    </Modal>
  )
}
