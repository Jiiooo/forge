// Dialog "Tambah alert pada gambar" (Tahap 5 T5-6): pilih garis (kanal), kondisi, pesan. Server menyalin titik gambar.
import { useState } from 'react'
import { api, ApiError, type AlertCond, type Tf } from '../api'
import { Modal } from '../components/Modal'
import type { Drawing } from '../drawing/store'
import { COND_LABEL, MAX_MESSAGE } from './alertLines'
import { Button } from '../components/Button'

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`)

export function DrawingAlertDialog({ accountId, symbol, label, drawing, tf, onClose, onCreated }: {
  accountId: string; symbol: string; label: string; drawing: Drawing; tf: Tf; onClose: () => void; onCreated: () => void
}) {
  const [cond, setCond] = useState<AlertCond>('cross')
  const [line, setLine] = useState<'main' | 'upper' | 'lower'>('main')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [id] = useState(uuid)
  const tooLong = message.length > MAX_MESSAGE

  const submit = async () => {
    if (tooLong) return
    setBusy(true)
    setError('')
    try {
      await api.alerts.create({ id, account_id: accountId, symbol, cond, message, kind: 'drawing',
                                ref: { drawing_id: drawing.id, tf, line: drawing.tool === 'parallel' ? line : 'main' } })
      onCreated()
      onClose()
    } catch (e) {
      setError(e instanceof ApiError && e.status === 503 ? 'Menunggu harga/data bar dari akun ini — coba lagi sebentar.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Alert pada gambar · ${label}`} onClose={onClose}>
      <form className="alert-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <span className="muted small">Garis dihitung di bar {tf}; alert terpicu bila harga menembus garis.</span>
        {drawing.tool === 'parallel' && (
          <label>Garis
            <select value={line} aria-label="Garis kanal" onChange={(e) => setLine(e.target.value as typeof line)}>
              <option value="main">Garis utama (A–B)</option><option value="upper">Garis atas</option><option value="lower">Garis bawah</option>
            </select>
          </label>
        )}
        <label>Kondisi
          <select value={cond} aria-label="Kondisi alert" onChange={(e) => setCond(e.target.value as AlertCond)}>
            {(Object.keys(COND_LABEL) as AlertCond[]).map((c) => <option key={c} value={c}>{COND_LABEL[c]}</option>)}
          </select>
        </label>
        <label>Pesan (opsional)
          <input value={message} aria-label="Pesan alert" onChange={(e) => setMessage(e.target.value)} />
        </label>
        {(error || tooLong) && <p className="error" role="alert">{error || `Pesan maksimal ${MAX_MESSAGE} karakter`}</p>}
        <div className="alert-actions">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>Batal</Button>
          <Button variant="primary" size="sm" type="submit" disabled={busy || tooLong}>Buat alert</Button>
        </div>
      </form>
    </Modal>
  )
}
