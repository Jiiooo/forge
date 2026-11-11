// Dialog konfirmasi + hasil Bulk Operations (T11). Tidak ada aksi tanpa klik konfirmasi; one-click tidak berlaku.
import { useEffect, useRef, useState } from 'react'
import { api, ApiError, newClientId, type BulkItem, type BulkRun, type PendingOrder, type Position } from '../api'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'
import { actionTitle, MAX_BULK_TICKETS, summarize, type BulkSpec, type BulkTarget } from './bulk'
import { fmt, money } from './validate'

const ITEM_TEXT: Record<BulkItem['status'], string> = {
  PENDING: 'Menunggu', SENDING: 'Berjalan…', OK: 'Berhasil', FAILED: 'Gagal', SKIPPED: 'Dilewati', UNKNOWN: 'Tidak pasti',
}
const ITEM_CLASS: Record<BulkItem['status'], string> = {
  PENDING: 'muted', SENDING: 'muted', OK: 'up', FAILED: 'down', SKIPPED: 'muted', UNKNOWN: 'warn-t',
}

/** POST /bulk dengan bulk_id yang SAMA bila jaringan putus: server mengembalikan run yang ada, tidak ada kiriman ganda (D2). */
async function postBulk(body: Parameters<typeof api.bulk>[0], attempts = 3): Promise<BulkRun> {
  for (let i = 1; ; i++) {
    try {
      return (await api.bulk(body)).run
    } catch (e) {
      if (!(e instanceof TypeError) || i >= attempts) throw e
      await new Promise((r) => setTimeout(r, 500 * i))
    }
  }
}

export function BulkDialog({ accountId, spec, targets, botExcluded, real, display, digits, onRunning, onClose }: {
  accountId: string; spec: BulkSpec; targets: BulkTarget[]; botExcluded: number; real: boolean
  display: (s: string) => string; digits: (s: string) => number
  onRunning?: (running: boolean) => void
  onClose: () => void
}) {
  const bulkId = useRef(newClientId())
  const [run, setRun] = useState<BulkRun | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  const sum = summarize(targets)
  const tooMany = targets.length > MAX_BULK_TICKETS
  const isOrders = spec.action.startsWith('delete')
  const needTyped = real && typed.trim() !== String(sum.count)
  const live = run?.status === 'RUNNING'

  useEffect(() => { onRunning?.(busy || live) }, [busy, live])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onRunning?.(false), [])                   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {      // kemajuan: GET /bulk/{id} tiap 500 ms selama RUNNING
    if (!run || run.status !== 'RUNNING') return
    const id = window.setInterval(() => {
      api.getBulk(run.bulk_id).then(setRun, () => undefined)
    }, 500)
    return () => window.clearInterval(id)
  }, [run?.bulk_id, run?.status])   // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = async () => {
    setBusy(true); setError('')
    try {
      setRun(await postBulk({
        account_id: accountId, bulk_id: bulkId.current, action: spec.action, symbol: spec.symbol, side: spec.side,
        tickets: targets.map((t) => t.ticket),
      }))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (run) {
    return (
      <Modal title={actionTitle(spec, display)} onClose={live ? () => {} : onClose}>
        <p role="status" aria-live="polite">
          {live ? `Berjalan: ${run.done} dari ${run.total}…` : `${run.status === 'DONE' ? 'Selesai' : 'Dihentikan'}: ${run.summary}`}
        </p>
        <ul className="bulk-result" aria-label="Hasil per tiket">
          {run.items.map((i) => (
            <li key={i.id}>
              <span>#{i.ticket}{i.ticket_by ? ` ↔ #${i.ticket_by}` : ''} {i.symbol ? display(i.symbol) : ''} {i.volume ?? ''}</span>
              <b className={ITEM_CLASS[i.status]}>{ITEM_TEXT[i.status]}</b>
              {i.reason && <span className="muted small">{i.reason}</span>}
            </li>
          ))}
        </ul>
        {run.status === 'STOPPED' && <p className="warn-t">Run dihentikan. Periksa tab Jurnal untuk status perintah yang tidak pasti.</p>}
        <div className="confirm-actions"><Button variant="primary" size="sm" onClick={onClose} disabled={live}>Tutup</Button></div>
      </Modal>
    )
  }

  const rows = [
    { label: 'Jumlah', value: `${sum.count} ${isOrders ? 'order' : spec.action === 'close_by' ? 'posisi (diperkirakan berpasangan)' : 'posisi'}` },
    { label: 'Simbol', value: sum.symbols.map(display).join(', ') || '—' },
    { label: 'Total lot', value: sum.lots },
    ...(isOrders ? [] : [{ label: 'Perkiraan P/L', value: <span className={sum.pnl >= 0 ? 'up' : 'down'}>{money(sum.pnl)}</span> }]),
  ]
  return (
    <Modal title={actionTitle(spec, display)} onClose={busy ? () => {} : onClose}>
      <div className="kv">
        {rows.map((r) => <div key={r.label}><span className="muted">{r.label}</span><b>{r.value}</b></div>)}
      </div>
      {!isOrders && <p className="muted small">P/L hanya perkiraan: harga bisa berubah antara dialog ini dan eksekusi.</p>}
      {botExcluded > 0 && <p className="muted small">{botExcluded} {isOrders ? 'order' : 'posisi'} milik bot tidak ikut.</p>}
      <details>
        <summary>Daftar tiket ({sum.count})</summary>
        <ul className="bulk-tickets">
          {targets.map((t) => (
            <li key={t.ticket}>
              #{t.ticket} {display(t.symbol)} {t.side.toUpperCase()} {t.volume}
              {'profit' in t
                ? <> · {fmt((t as Position).price_open, digits(t.symbol))} · <span className={(t as Position).profit >= 0 ? 'up' : 'down'}>{money((t as Position).profit + (t as Position).swap)}</span></>
                : <> · {(t as PendingOrder).type.toUpperCase()} @ {fmt((t as PendingOrder).price_open, digits(t.symbol))}</>}
            </li>
          ))}
        </ul>
      </details>
      {real && (
        <label className="field real-warn" role="alert">
          <span>AKUN REAL: ketik jumlah tiket ({sum.count}) untuk melanjutkan</span>
          <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Ketik jumlah tiket" />
        </label>
      )}
      {tooMany && <p className="error" role="alert">Maksimal {MAX_BULK_TICKETS} tiket per aksi. Persempit sasaran (mis. per simbol).</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="confirm-actions">
        <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>Batal</Button>
        <Button variant="danger" size="sm" onClick={confirm} disabled={busy || sum.count === 0 || tooMany || needTyped}>
          {busy ? 'Mengirim…' : isOrders ? `Hapus ${sum.count} order` : `Tutup ${sum.count} posisi`}
        </Button>
      </div>
    </Modal>
  )
}
