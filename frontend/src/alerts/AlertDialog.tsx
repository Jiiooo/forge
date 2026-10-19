// Dialog tambah alert (Tahap 4 T5): harga, kondisi, pesan; peringatan bila bid sudah di sisi tujuan.
import { useEffect, useState } from 'react'
import { api, ApiError, live, type AlertCond, type Quote } from '../api'
import { Modal } from '../components/Modal'
import { COND_LABEL, MAX_MESSAGE, checkDraft, sideWarning } from './alertLines'

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`)

export function AlertDialog({ accountId, symbol, label, digits, onClose, onCreated }: {
  accountId: string; symbol: string; label: string; digits: number; onClose: () => void; onCreated: () => void
}) {
  const [bid, setBid] = useState<number | null>(null)
  const [price, setPrice] = useState('')
  const [cond, setCond] = useState<AlertCond>('cross')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [id] = useState(uuid)          // satu id per dialog: POST diulang tidak membuat alert ganda

  useEffect(() => live.subscribeQuotes(accountId, symbol, (q: Quote) => setBid(q.bid)), [accountId, symbol])
  // harga bawaan = bid saat quote pertama masuk, kecuali pengguna sudah mengetik
  useEffect(() => { if (bid !== null) setPrice((p) => (p === '' ? bid.toFixed(digits) : p)) }, [bid, digits])

  const draft = checkDraft(price, message)
  const warn = draft.price !== undefined ? sideWarning(cond, draft.price, bid) : null

  const submit = async () => {
    if (draft.error || draft.price === undefined) { setError(draft.error ?? ''); return }
    setBusy(true)
    setError('')
    try {
      await api.alerts.create({ id, account_id: accountId, symbol, cond, price: draft.price, message })
      onCreated()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 503) setError('Menunggu harga dari akun ini — tunggu quote masuk, lalu coba lagi.')
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Alert harga · ${label}`} onClose={onClose}>
      <form className="alert-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <label>Harga
          <input value={price} inputMode="decimal" aria-label="Harga alert" autoFocus onChange={(e) => setPrice(e.target.value)} />
        </label>
        <span className="muted small">Bid sekarang: {bid === null ? 'menunggu…' : bid.toFixed(digits)}</span>
        <label>Kondisi
          <select value={cond} aria-label="Kondisi alert" onChange={(e) => setCond(e.target.value as AlertCond)}>
            {(Object.keys(COND_LABEL) as AlertCond[]).map((c) => <option key={c} value={c}>{COND_LABEL[c]}</option>)}
          </select>
        </label>
        <label>Pesan (opsional)
          <input value={message} maxLength={MAX_MESSAGE + 50} aria-label="Pesan alert" onChange={(e) => setMessage(e.target.value)} />
        </label>
        <span className="muted small">{message.length}/{MAX_MESSAGE}</span>
        {warn && <p className="warn" role="note">{warn}</p>}
        {(error || draft.error) && (price !== '' || error) && <p className="error" role="alert">{error || draft.error}</p>}
        <div className="alert-actions">
          <button type="button" className="ghost" onClick={onClose}>Batal</button>
          <button type="submit" className="primary" disabled={busy || !!draft.error}>Buat alert</button>
        </div>
      </form>
    </Modal>
  )
}
