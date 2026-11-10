import { useState } from 'react'
import { api, ApiError, type Account, type DeleteResult } from '../api'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'

/** Hapus akun: ketik nama akun; kotak "sudah memastikan" hanya muncul bila server menolak karena akun tidak tersambung. */
export function DeleteAccountDialog({ account, onClose, onDeleted }: { account: Account; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('')
  const [needForce, setNeedForce] = useState(false)
  const [force, setForce] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<DeleteResult | null>(null)

  const submit = async () => {
    setBusy(true); setError('')
    try {
      setDone(await api.deleteAccount(account.id, typed, force))
      onDeleted()
    } catch (e) {
      setError((e as Error).message)
      if (e instanceof ApiError && e.extra.needs_force) setNeedForce(true)
    } finally { setBusy(false) }
  }

  if (done) {
    return (
      <Modal title="Akun dihapus" onClose={onClose}>
        <p>Akun <b>{account.id}</b> dihapus.</p>
        {done.folder_deleted ? <p className="muted small">{done.folder_detail}</p> : <p className="warn">{done.folder_detail}</p>}
        {done.from_file && <p className="muted small">Akun ini berasal dari accounts.json; sebaiknya hapus barisnya dari file itu.</p>}
        <div className="row-actions"><Button variant="secondary" size="sm" onClick={onClose}>Tutup</Button></div>
      </Modal>
    )
  }
  return (
    <Modal title={`Hapus akun ${account.id}`} onClose={onClose}>
      <p className="warn">Folder terminal akan dihapus permanen. Posisi dan order harus sudah tertutup, bot harus berhenti.</p>
      {account.terminal_dir && <p className="small">Folder yang dihapus: <code>{account.terminal_dir}</code></p>}
      <label className="field">Ketik <b>{account.id}</b> untuk konfirmasi
        <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Ketik nama akun" autoFocus />
      </label>
      {needForce && (
        <label className="check">
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
          Saya sudah memastikan tidak ada posisi/order terbuka di akun ini
        </label>
      )}
      {error && <div className="error small" role="alert">{error}</div>}
      <div className="row-actions">
        <Button variant="danger" size="sm" disabled={busy || typed !== account.id || (needForce && !force)} onClick={submit}>Hapus</Button>
        <Button variant="secondary" size="sm" onClick={onClose}>Batal</Button>
      </div>
    </Modal>
  )
}
