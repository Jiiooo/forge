// "Lampirkan ke trade…" (T13B-3): pilih trade akun+simbol slot aktif, lalu unggah PNG snapshot.
import { useEffect, useState } from 'react'
import { api, type JournalTrade } from '../api'
import { Button } from '../components/Button'
import { Modal } from '../components/Modal'
import { fmtMoney, fmtTime, signClass } from './format'
import { uploadErrorMessage } from './TradeDetail'

export function AttachDialog({ accountId, symbol, blob, onClose }: { accountId: string; symbol: string; blob: Blob; onClose: () => void }) {
  const [trades, setTrades] = useState<JournalTrade[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState('')

  useEffect(() => {
    api.journal.trades({ accounts: [accountId], symbol }, 0).then((r) => setTrades(r.trades.slice(0, 20)), (e: Error) => setErr(e.message))
  }, [accountId, symbol])

  const attach = async (t: JournalTrade) => {
    setErr(''); setBusy(`${t.position_id}.${t.seq}`)
    try {
      await api.journal.upload(t.account_id, t.position_id, t.seq, blob)
      setDone(`Snapshot dilampirkan ke #${t.position_id}`)
    } catch (e) { setErr(uploadErrorMessage(e)) }
    finally { setBusy(null) }
  }

  return (
    <Modal title="Lampirkan snapshot ke trade" onClose={onClose} footer={<Button variant="ghost" onClick={onClose}>{done ? 'Tutup' : 'Batal'}</Button>}>
      <p className="jr-note-s">Trade terbuka/terakhir untuk {symbol} di akun aktif. Maks 5 lampiran per trade, 2 MB.</p>
      {trades === null && !err && <p>Memuat…</p>}
      {trades?.length === 0 && <p>Belum ada trade untuk simbol ini di jurnal.</p>}
      <ul className="jr-pick">
        {trades?.map((t) => (
          <li key={`${t.position_id}.${t.seq}`}>
            <span>#{t.position_id} · {t.side === 'buy' ? 'Buy' : 'Sell'} · {t.status === 'closed' ? fmtTime(t.close_ms) : 'terbuka'}</span>
            <span className={signClass(t.net)}>{fmtMoney(t.net, t.currency)}</span>
            <Button size="sm" variant="secondary" disabled={busy !== null || !!done} onClick={() => void attach(t)}>{busy === `${t.position_id}.${t.seq}` ? 'Mengunggah…' : 'Lampirkan'}</Button>
          </li>
        ))}
      </ul>
      {err && <div role="alert" className="jr-msg warn">{err}</div>}
      {done && <div role="status" className="jr-msg">{done}</div>}
    </Modal>
  )
}
