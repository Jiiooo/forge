// Dialog tambah alert (Tahap 4 T5): harga, kondisi, pesan; peringatan bila bid sudah di sisi tujuan.
// Jenis "Indikator" memakai Mt5AlertForm (T8B-1); form RSI/SMA/EMA lama tidak dibuat lagi dari UI (R7).
import { useEffect, useState } from 'react'
import { api, ApiError, live, type AlertCond, type Quote } from '../api'
import { Modal } from '../components/Modal'
import type { IndicatorInstance } from '../indicators/mt5/types'
import { COND_LABEL, MAX_MESSAGE, checkDraft, sideWarning } from './alertLines'
import { Mt5AlertForm } from './Mt5AlertForm'
import { Button } from '../components/Button'

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`)

export function AlertDialog({ accountId, symbol, label, digits, chartTf = 'H1', customTfs, instances = [], lockedInstance, initialPrice, onClose, onCreated }: {
  accountId: string; symbol: string; label: string; digits: number; onClose: () => void; onCreated: () => void
  chartTf?: string
  customTfs?: readonly string[]
  /** instance MT5 aktif di chart (pembanding lintas indikator) */
  instances?: IndicatorInstance[]
  /** jalan dari chart: alert indikator dengan tipe/input terkunci */
  lockedInstance?: IndicatorInstance
  /** dari menu klik kanan chart: harga awal alert (menggantikan bid) */
  initialPrice?: number
}) {
  const [bid, setBid] = useState<number | null>(null)
  const [price, setPrice] = useState(initialPrice !== undefined ? initialPrice.toFixed(digits) : '')
  const [cond, setCond] = useState<AlertCond>('cross')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState<'price' | 'indicator'>(lockedInstance ? 'indicator' : 'price')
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
    <Modal title={`${kind === 'price' ? 'Alert harga' : 'Alert indikator'} · ${label}`} onClose={onClose}>
      {!lockedInstance && (
        <label className="alert-form">Jenis
          <select value={kind} aria-label="Jenis alert" onChange={(e) => setKind(e.target.value as 'price' | 'indicator')}>
            <option value="price">Harga</option>
            <option value="indicator">Indikator</option>
          </select>
        </label>
      )}
      {kind === 'indicator'
        ? <Mt5AlertForm accountId={accountId} symbol={symbol} chartTf={chartTf} customTfs={customTfs} instance={lockedInstance} instances={instances}
                        onClose={onClose} onCreated={onCreated} />
        : (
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
              <Button variant="secondary" size="sm" type="button" onClick={onClose}>Batal</Button>
              <Button variant="primary" size="sm" type="submit" disabled={busy || !!draft.error}>Buat alert</Button>
            </div>
          </form>
        )}
    </Modal>
  )
}
