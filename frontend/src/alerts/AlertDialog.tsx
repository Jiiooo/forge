// Dialog tambah alert (Tahap 4 T5): harga, kondisi, pesan; peringatan bila bid sudah di sisi tujuan.
import { useEffect, useState } from 'react'
import { api, ApiError, live, type AlertCond, type Quote } from '../api'
import { Modal } from '../components/Modal'
import { ALERT_TFS, COND_LABEL, MAX_MESSAGE, checkDraft, checkIndicator, sideWarning, type IndKind } from './alertLines'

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
  const [kind, setKind] = useState<'price' | 'indicator'>('price')
  const [ind, setInd] = useState<IndKind>('rsi')
  const [n, setN] = useState('14')
  const [tf, setTf] = useState('H1')
  const [value, setValue] = useState('30')
  const [id] = useState(uuid)          // satu id per dialog: POST diulang tidak membuat alert ganda

  useEffect(() => live.subscribeQuotes(accountId, symbol, (q: Quote) => setBid(q.bid)), [accountId, symbol])
  // harga bawaan = bid saat quote pertama masuk, kecuali pengguna sudah mengetik
  useEffect(() => { if (bid !== null) setPrice((p) => (p === '' ? bid.toFixed(digits) : p)) }, [bid, digits])

  const priceDraft = checkDraft(price, message)
  const indDraft = checkIndicator({ ind, n, tf, value }, message)
  const draft = kind === 'price' ? priceDraft : indDraft
  const warn = kind === 'price' && priceDraft.price !== undefined ? sideWarning(cond, priceDraft.price, bid) : null

  const submit = async () => {
    if (draft.error) { setError(draft.error); return }
    setBusy(true)
    setError('')
    try {
      if (kind === 'price') {
        if (priceDraft.price === undefined) return
        await api.alerts.create({ id, account_id: accountId, symbol, cond, price: priceDraft.price, message })
      } else {
        await api.alerts.create({ id, account_id: accountId, symbol, cond, message, kind: 'indicator', ref: indDraft.ref })
      }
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
      <form className="alert-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <label>Jenis
          <select value={kind} aria-label="Jenis alert" onChange={(e) => setKind(e.target.value as 'price' | 'indicator')}>
            <option value="price">Harga</option>
            <option value="indicator">Indikator</option>
          </select>
        </label>
        {kind === 'price' ? (
          <>
            <label>Harga
              <input value={price} inputMode="decimal" aria-label="Harga alert" autoFocus onChange={(e) => setPrice(e.target.value)} />
            </label>
            <span className="muted small">Bid sekarang: {bid === null ? 'menunggu…' : bid.toFixed(digits)}</span>
          </>
        ) : (
          <>
            <label>Indikator
              <select value={ind} aria-label="Indikator alert" onChange={(e) => setInd(e.target.value as IndKind)}>
                <option value="rsi">RSI</option><option value="sma">SMA</option><option value="ema">EMA</option>
              </select>
            </label>
            <label>Periode
              <input value={n} inputMode="numeric" aria-label="Periode indikator" onChange={(e) => setN(e.target.value)} />
            </label>
            <label>Timeframe
              <select value={tf} aria-label="Timeframe indikator" onChange={(e) => setTf(e.target.value)}>
                {ALERT_TFS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            {ind === 'rsi' && (
              <label>Nilai RSI
                <input value={value} inputMode="decimal" aria-label="Nilai RSI" onChange={(e) => setValue(e.target.value)} />
              </label>
            )}
            <span className="muted small">
              {ind === 'rsi' ? 'RSI' : 'Harga close'} dibandingkan saat bar {tf} tutup{ind === 'rsi' ? '' : ` dengan ${ind.toUpperCase()}(${n || '?'})`}.
            </span>
          </>
        )}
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
        {(error || draft.error) && (kind !== 'price' || price !== '' || error) && <p className="error" role="alert">{error || draft.error}</p>}
        <div className="alert-actions">
          <button type="button" className="ghost" onClick={onClose}>Batal</button>
          <button type="submit" className="primary" disabled={busy || !!draft.error}>Buat alert</button>
        </div>
      </form>
    </Modal>
  )
}
