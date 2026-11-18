// Tab "Alert" di panel bawah (Tahap 4 T5): daftar alert akun, aktifkan ulang, hapus, dan panel notifikasi push.
import { useEffect, useState } from 'react'
import { api, ApiError, type AlertRow } from '../api'
import { COND_LABEL, describeAlert, isLegacyIndicator } from './alertLines'
import { isDesktopApp } from '../desktop'
import { browserEnv, DESKTOP_NOTIFY_TEXT, disablePush, enablePush, INSECURE_TEXT, isSubscribed, PENDING_TEXT, PERMISSION_HELP, PERMISSION_TIMEOUT_MS, pushSupport, UNSUPPORTED_TEXT, type PushEnv } from './notify'
import { Button } from '../components/Button'
import { RotateCw, X } from 'lucide-react'
import { IconButton } from '../components/Button'

const when = (ms: number) => new Date(ms).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export function NotifyPanel({ env = browserEnv() }: { env?: PushEnv }) {
  const support = pushSupport(env)
  const desktop = isDesktopApp()
  const [perm, setPerm] = useState(() => (typeof Notification === 'undefined' ? 'denied' : Notification.permission))
  const [on, setOn] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState(false)
  useEffect(() => { void isSubscribed(env).then(setOn) }, [env])

  if (desktop) {
    return (
      <div className="notify">
        <span className={perm === 'granted' ? 'up' : 'muted small'}>{perm === 'granted' ? DESKTOP_NOTIFY_TEXT : 'Notifikasi Windows belum diizinkan.'}</span>
        {perm !== 'granted' && (
          <Button variant="secondary" size="sm" onClick={() => void Notification.requestPermission().then(setPerm)}>Izinkan notifikasi</Button>
        )}
      </div>
    )
  }
  if (support === 'insecure') return <p className="muted small notify" role="note">{INSECURE_TEXT}</p>
  if (support === 'unsupported') return <p className="muted small notify" role="note">{UNSUPPORTED_TEXT}</p>
  const run = async (fn: () => Promise<{ ok: boolean; message: string }>, after: (ok: boolean) => void) => {
    setBusy(true)
    const r = await fn()
    setMsg(r.message)
    after(r.ok)
    setBusy(false)
  }
  // Temuan G1: ketukan pertama tanpa umpan balik. Tampilkan status menunggu, lalu panduan bila izin tak kunjung dijawab.
  const enable = async () => {
    setHelp(false)
    if (env.permission?.() === 'denied') { setMsg(''); setHelp(true); return }
    setMsg(PENDING_TEXT)
    const timer = setTimeout(() => setHelp(true), PERMISSION_TIMEOUT_MS)
    try {
      await run(() => enablePush(api.push, env), (ok) => {
        if (ok) setOn(true)
        else if (env.permission?.() === 'denied') setHelp(true)
      })
    } finally { clearTimeout(timer) }
  }
  return (
    <div className="notify">
      {on
        ? <>
            <span className="up">Notifikasi aktif di perangkat ini.</span>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void run(async () => {
              try { const r = await api.push.test(); return { ok: true, message: `Notifikasi uji dikirim ke ${r.sent_to} perangkat.` } }
              catch (e) { return { ok: false, message: (e as Error).message } }
            }, () => {})}>Kirim uji</Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void run(() => disablePush(api.push, env), (ok) => ok && setOn(false))}>Matikan</Button>
          </>
        : <Button variant="secondary" size="sm" disabled={busy} onClick={() => void enable()}>Aktifkan notifikasi</Button>}
      {msg && <span className="muted small" role="status">{msg}</span>}
      {help && !on && <span className="warn-t small" role="note">{PERMISSION_HELP}</span>}
    </div>
  )
}

export function AlertsTab({ alerts, monitored, accountId, display, digits, reload, notifyPanel }: {
  alerts: AlertRow[]; monitored: boolean; accountId: string; display: (s: string) => string; digits: (s: string) => number
  reload: () => void; notifyPanel?: React.ReactNode
}) {
  const [error, setError] = useState('')
  const act = (p: Promise<unknown>) => p.then(() => { setError(''); reload() }, (e: Error) => {
    setError(e instanceof ApiError && e.status === 503 ? 'Menunggu harga dari akun ini — coba lagi sebentar.' : e.message)
    reload()
  })
  return (
    <div className="alerts-tab">
      {!monitored && alerts.some((a) => a.status === 'active') && (
        <p className="warn" role="alert">Akun tidak dipantau: server sedang tidak menerima harga dari terminal, alert tidak diperiksa sampai akun pulih.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {notifyPanel}
      {!alerts.length
        ? <div className="empty">Belum ada alert. Klik tombol Alert di atas atau Alt+A.</div>
        : (
          <table className="tt alerts-table">
            <thead><tr><th>Simbol</th><th>Kondisi</th><th>Harga</th><th>Pesan</th><th>Status</th><th className="hide-m">Dibuat</th><th /></tr></thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id}>
                  <td className="c-sym">{display(a.symbol)}</td>
                  <td className="c-cond">{a.ref && a.kind === 'indicator' && 'type' in a.ref ? 'Indikator' : COND_LABEL[a.cond]}</td>
                  <td className="c-price">
                    {describeAlert(a) ?? a.price.toFixed(digits(a.symbol))}
                    {isLegacyIndicator(a) && <span className="tag-lama" title="Alert bentuk lama (RSI/SMA/EMA), tetap berjalan"> lama</span>}
                  </td>
                  <td className="muted c-msg">{a.message}</td>
                  <td className="c-status">
                    {a.status === 'cancelled'
                      ? <span className="muted">Dibatalkan (gambar dihapus)</span>
                      : a.status === 'fired'
                      ? <span className="warn-t">Terpicu {a.fired_at ? when(a.fired_at) : ''}{a.fired_price != null ? ` @ ${a.fired_price.toFixed(digits(a.symbol))}` : ''}</span>
                      : !monitored ? <span className="warn-t">Tidak dipantau</span>
                      : a.eval_error ? <span className="warn-t" title={a.eval_error}>Tidak dipantau: {a.eval_error}</span>
                      : <span className="up">Aktif</span>}
                  </td>
                  <td className="muted hide-m c-made">{when(a.created_at)}</td>
                  <td className="c-act">
                    {a.status === 'fired' && (
                      <IconButton size="sm" aria-label={`Aktifkan ulang alert ${a.symbol}`} title="Aktifkan ulang"
                              onClick={() => void act(api.alerts.update(a.id, { version: a.version, reactivate: true }))} icon={<RotateCw size={14} aria-hidden />} />
                    )}
                    <IconButton size="sm" aria-label={`Hapus alert ${a.symbol}`} title="Hapus" onClick={() => void act(api.alerts.remove(accountId, a.id))} icon={<X size={14} aria-hidden />} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </div>
  )
}
