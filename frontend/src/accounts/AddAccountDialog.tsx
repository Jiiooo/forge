import { useEffect, useState } from 'react'
import { api, type PendingAccount } from '../api'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'
import { TerminalSetup } from './TerminalSetup'

const ID_RE = /^[a-z0-9][a-z0-9-]{2,31}$/
const ACTIVE = ['COPYING', 'WAITING_LOGIN', 'IDENTIFIED']
const NEEDS_SETUP_RE = /template terminal|tidak ada di template|_template/i
const END_TEXT: Record<string, string> = {
  ADDED: 'Akun berhasil ditambahkan.',
  CANCELLED: 'Penambahan dibatalkan; terminal ditutup dan folder dihapus.',
  TIMED_OUT: 'Waktu menunggu login habis; terminal ditutup dan folder dihapus.',
  FAILED: 'Penambahan gagal.',
  REJECTED_DUPLICATE: 'Akun ini sudah terdaftar.',
}

/** Tambah akun: nama → salin terminal → pengguna login di PC → identitas → Simpan. Poll 1 dtk selama alur aktif. */
export function AddAccountDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [id, setId] = useState('')
  const [label, setLabel] = useState('')
  const [flow, setFlow] = useState<PendingAccount | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = !!flow && ACTIVE.includes(flow.state)

  useEffect(() => {
    if (!active) return
    const t = window.setInterval(() => {
      api.pendingAccount().then((p) => p && setFlow(p), () => {})
    }, 1000)
    return () => window.clearInterval(t)
  }, [active])

  const idOk = ID_RE.test(id)
  const run = async (f: () => Promise<PendingAccount>) => {
    setBusy(true); setError('')
    try {
      const p = await f()
      setFlow(p)
      if (p.state === 'ADDED') onAdded()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  let body
  if (!flow) {
    body = (
      <>
        <label className="field">Nama akun (jadi id dan nama folder)
          <input value={id} onChange={(e) => setId(e.target.value.trim())} placeholder="mis. exness-demo-3" aria-label="Nama akun" autoFocus />
        </label>
        {id && !idOk && <div className="warn small">3–32 karakter: huruf kecil, angka, tanda hubung; diawali huruf/angka.</div>}
        <label className="field">Label (opsional)
          <input value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Label" maxLength={60} />
        </label>
      </>
    )
  } else if (flow.state === 'COPYING') {
    body = <p>Menyalin terminal…</p>
  } else if (flow.state === 'WAITING_LOGIN') {
    body = (
      <p>
        Terminal MT5 baru terbuka <b>di layar PC</b>. Login lewat File → Login to Trade Account (atau buka akun demo baru),
        centang <b>Save password</b>. Menunggu… (percobaan {flow.attempts}). Login tidak bisa dilakukan dari HP.
      </p>
    )
  } else if (flow.state === 'IDENTIFIED' && flow.identity) {
    const real = flow.identity.trade_mode === 'real'
    body = (
      <>
        <p>
          Akun <b>{flow.identity.login}</b> @ {flow.identity.server}<br />
          <span className="muted">{flow.identity.company} · {flow.identity.name} · {flow.identity.currency}</span>{' '}
          <span className={`badge ${real ? 'real' : 'demo'}`}>{flow.identity.trade_mode.toUpperCase()}</span>
        </p>
        {real && <p className="error">Trading di akun real masih terkunci; dibuka di langkah terpisah.</p>}
      </>
    )
  } else if (flow.state === 'FAILED' && NEEDS_SETUP_RE.test(flow.detail)) {
    body = (
      <>
        <p>TradeDesk belum disiapkan memakai MetaTrader 5 di komputer ini. Selesaikan langkah di bawah, lalu coba lagi.</p>
        <TerminalSetup onReady={() => setFlow(null)} />
      </>
    )
  } else {
    body = (
      <>
        <p>{END_TEXT[flow.state] ?? flow.state}</p>
        {flow.detail && <p className="warn small">{flow.detail}</p>}
      </>
    )
  }

  return (
    <Modal title="Tambah akun" onClose={onClose}>
      {body}
      {error && <div className="error small" role="alert">{error}</div>}
      <div className="row-actions">
        {!flow && <Button variant="primary" size="sm" disabled={!idOk || busy} onClick={() => run(() => api.startAddAccount(id, label))}>Mulai</Button>}
        {flow?.state === 'IDENTIFIED' && <Button variant="primary" size="sm" disabled={busy} onClick={() => run(api.confirmAddAccount)}>Simpan</Button>}
        {active && <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(api.cancelAddAccount)}>Batal</Button>}
        {!active && <Button variant="secondary" size="sm" onClick={onClose}>Tutup</Button>}
      </div>
    </Modal>
  )
}
