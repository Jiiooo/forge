import { useState } from 'react'
import { api, type Account, type RealKeys } from '../api'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'

/** Kunci 2 (T7A-5): ketik id akun + password aplikasi untuk mengizinkan trading real di akun ini. */
export function RealTradingDialog({ account, onClose, onDone }: { account: Account; onClose: () => void; onDone: (k: RealKeys) => void }) {
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true); setError('')
    try {
      onDone(await api.setRealTrading(account.id, true, typed, password))
      onClose()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Izinkan trading real: ${account.id}`} onClose={onClose}>
      <p className="blocked" role="alert">Order sungguhan memakai uang Anda. Kesalahan tidak bisa dibatalkan.</p>
      <p className="small">Akun <b>{account.broker} {account.login}</b> ({account.server}). Izin terikat ke login dan server ini; bila berubah, izin mati.</p>
      {account.real_trading && !account.real_trading.server_allowed && (
        <p className="warn small">Server masih terkunci (TRADEDESK_ALLOW_REAL belum disetel). Izin akun tersimpan, tetapi order tetap ditolak sampai env disetel.</p>
      )}
      <label className="field">Ketik <b>{account.id}</b> untuk konfirmasi
        <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Ketik id akun" autoFocus />
      </label>
      <label className="field">Password aplikasi
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password aplikasi" autoComplete="current-password" />
      </label>
      {error && <div className="error small" role="alert">{error}</div>}
      <div className="row-actions">
        <Button variant="danger" size="sm" disabled={busy || typed !== account.id || !password} onClick={submit}>Izinkan trading real</Button>
        <Button variant="secondary" size="sm" onClick={onClose}>Batal</Button>
      </div>
    </Modal>
  )
}
