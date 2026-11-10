// Daftar sesi replay tersimpan di tab Jurnal (Tahap 4 T4): daftar, detail trade, hapus dengan konfirmasi.
import { useCallback, useEffect, useState } from 'react'
import { api, type ReplaySessionRow } from '../api'
import { Button } from '../components/Button'
import { Trash2 } from 'lucide-react'
import { IconButton } from '../components/Button'

const fmt = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? '—' : v.toFixed(d))
const when = (ms: number) => new Date(ms).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })

export function JournalTab({ accountId, refreshKey, display = (s: string) => s }: { accountId: string; refreshKey: number; display?: (s: string) => string }) {
  const [rows, setRows] = useState<ReplaySessionRow[] | null>(null)
  const [open, setOpen] = useState<ReplaySessionRow | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    api.replaySessions(accountId).then(setRows, (e: Error) => setError(e.message))
  }, [accountId])
  useEffect(() => { setOpen(null); setConfirm(null); load() }, [load, refreshKey])

  const show = (r: ReplaySessionRow) => {
    if (open?.id === r.id) { setOpen(null); return }
    api.replaySession(r.id).then(setOpen, (e: Error) => setError(e.message))
  }
  const remove = (id: string) => {
    api.deleteReplaySession(accountId, id).then(() => { setConfirm(null); if (open?.id === id) setOpen(null); load() }, (e: Error) => setError(e.message))
  }

  if (error) return <div className="empty" role="alert">{error}</div>
  if (!rows?.length) return null
  return (
    <div className="rjour" aria-label="Sesi replay">
      <h4>Sesi replay</h4>
      {rows.map((r) => (
        <div key={r.id}>
          <div className="jrow rrow">
            <button className="linkish" onClick={() => show(r)} aria-expanded={open?.id === r.id}>
              {display(r.symbol)} {r.tf} · {when(r.start_ms)} → {when(r.end_ms)}
            </button>
            <span>{r.n_trades ?? r.summary.n} trx</span>
            <b className={r.result >= 0 ? 'up' : 'down'}>{r.result >= 0 ? '+' : ''}{fmt(r.result)} {String(r.summary.currency ?? '')}</b>
            <span className="muted">WR {r.win_rate === null ? '—' : `${Math.round(r.win_rate)}%`}</span>
            <time className="muted">{when(r.created_at)}</time>
            {confirm === r.id
              ? <span><Button variant="danger" size="sm" onClick={() => remove(r.id)}>Ya, hapus</Button> <Button variant="secondary" size="sm" onClick={() => setConfirm(null)}>Batal</Button></span>
              : <IconButton size="sm" aria-label={`Hapus sesi ${r.symbol}`} title="Hapus sesi" onClick={() => setConfirm(r.id)} icon={<Trash2 size={14} aria-hidden />} />}
          </div>
          {open?.id === r.id && open.trades && (
            <table className="tt rdetail">
              <thead><tr><th>Arah</th><th>Lot</th><th>Buka</th><th>Tutup</th><th>Alasan</th><th>P/L</th><th>Waktu tutup</th></tr></thead>
              <tbody>
                {open.trades.map((t, i) => (
                  <tr key={i}>
                    <td><span className={`side-b ${t.side}`}>{String(t.side).toUpperCase()}</span></td>
                    <td>{t.lot}</td><td>{fmt(t.open, 5)}</td><td>{fmt(t.close, 5)}</td>
                    <td>{String(t.reason).toUpperCase()}{t.ambiguous ? ' (SL&TP)' : ''}</td>
                    <td className={t.pl >= 0 ? 'up' : 'down'}>{fmt(t.pl)}</td>
                    <td>{when(t.t_close)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </div>
  )
}
