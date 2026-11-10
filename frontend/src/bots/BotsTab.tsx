import { useCallback, useEffect, useState } from 'react'
import { api, type BotEvent, type BotLimits, type BotListing, type BotRow, type Tf } from '../api'
import { ConfirmDialog } from '../trading/ConfirmDialog'
import { Modal } from '../components/Modal'
import { isRealMode } from '../trading/realKeys'
import { RulesForm } from './RulesForm'
import { describeBot } from './botRules'
import { Button } from '../components/Button'

const POLL_MS = 5000
const STATE_TEXT: Record<string, string> = {
  STOPPED: 'Berhenti', RUNNING: 'Berjalan', PAUSED: 'Dijeda', PAUSED_UNCERTAIN: 'Dijeda: perintah tidak pasti',
  HALTED_DAILY_LOSS: 'Berhenti: rugi harian', BLOCKED_REAL: 'Diblokir: kunci trading real belum lengkap',
}
const STATE_CLASS: Record<string, string> = { RUNNING: 'up', HALTED_DAILY_LOSS: 'down', BLOCKED_REAL: 'down', PAUSED_UNCERTAIN: 'warn-t', PAUSED: 'warn-t' }
const LIMIT_FIELDS: [keyof BotLimits, string][] = [
  ['lot_max', 'Lot maks'], ['risk_pct', 'Risiko/order %'], ['daily_loss_pct', 'Rugi harian %'], ['max_positions', 'Posisi maks'],
]
const EVENT_TEXT: Record<string, string> = {
  created: 'Bot dibuat', started: 'Dimulai', paused: 'Dijeda', rejected: 'Ditolak', order_sent: 'Order dikirim',
  halted_daily_loss: 'Berhenti: rugi harian', new_broker_day_resume: 'Lanjut: hari broker baru', paused_uncertain: 'Dijeda: perintah tidak pasti',
  uncertain_cleared: 'Perintah tidak pasti selesai', resumed_after_restart: 'Dilanjutkan setelah restart', resume_blocked: 'Tidak dilanjutkan',
  strategy_error: 'Strategi error', paused_strategy_error: 'Dijeda: strategi error', blocked_real: 'Diblokir: akun bukan demo',
  paused_real_restart: 'Dijeda setelah restart (akun REAL)', unblocked: 'Blokir dibuka', bot_real_enabled: 'Saklar bot real dinyalakan',
  bot_real_disabled: 'Saklar bot real dimatikan', config_changed: 'Batas/parameter diubah', kill_on: 'Saklar mati: aktif', kill_off: 'Saklar mati: dilepas', close_positions: 'Tutup posisi bot',
}

function eventLine(e: BotEvent): string {
  const d = e.detail as Record<string, any>
  const t = new Date(e.t).toLocaleString()
  const extra = d.text ?? d.reason ?? d.error ?? (e.kind === 'order_sent' ? `lot ${d.lot}` : '')
  return `${t} · ${EVENT_TEXT[e.kind] ?? e.kind}${extra ? ` — ${extra}` : ''}`
}

const money = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(2)

function LimitsForm({ bot, onDone }: { bot: BotRow; onDone: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(LIMIT_FIELDS.map(([k]) => [k, String(bot.limits[k])])))
  const [err, setErr] = useState('')
  const save = async () => {
    setErr('')
    try {
      await api.bots.update(bot.id, { limits: Object.fromEntries(LIMIT_FIELDS.map(([k]) => [k, Number(v[k])])) as unknown as BotLimits })
      onDone()
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="bot-limits">
      {LIMIT_FIELDS.map(([k, label]) => (
        <label key={k}>{label}
          <input inputMode="decimal" aria-label={`${label} bot ${bot.id}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      {err && <p className="error" role="alert">{err}</p>}
      <Button variant="primary" size="sm" onClick={save}>Simpan batas</Button>
    </div>
  )
}

const PARAM_LABEL: Record<string, string> = { fast: 'SMA cepat', slow: 'SMA lambat', atr: 'Periode ATR', sl_atr: 'SL (× ATR)', tp_atr: 'TP (× ATR, 0 = tanpa)' }

function ParamsForm({ bot, onDone }: { bot: BotRow; onDone: () => void }) {
  if (bot.strategy === 'indicator_rules') {
    return (
      <RulesForm accountId={bot.account_id} symbol={bot.symbol} tf={bot.tf} initial={bot.params} submitLabel="Simpan parameter"
                 onSubmit={async (params) => { await api.bots.update(bot.id, { params }); onDone() }} />
    )
  }
  return <FlatParamsForm bot={bot} onDone={onDone} />
}

function FlatParamsForm({ bot, onDone }: { bot: BotRow; onDone: () => void }) {
  const keys = Object.keys(bot.params).filter((k) => k !== 'risk_pct')
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((k) => [k, String(bot.params[k])])))
  const [err, setErr] = useState('')
  const save = async () => {
    setErr('')
    try {
      await api.bots.update(bot.id, { params: Object.fromEntries(keys.map((k) => [k, Number(v[k])])) })
      onDone()
    } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="bot-limits">
      <div className="small muted">Ukuran order mengikuti "Risiko/order %" di Batas.</div>
      {keys.map((k) => (
        <label key={k}>{PARAM_LABEL[k] ?? k}
          <input inputMode="decimal" aria-label={`${PARAM_LABEL[k] ?? k} bot ${bot.id}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      {err && <p className="error" role="alert">{err}</p>}
      <Button variant="primary" size="sm" onClick={save}>Simpan parameter</Button>
    </div>
  )
}

function BotCard({ bot, reload, onError }: { bot: BotRow; reload: () => void; onError: (m: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [editingParams, setEditingParams] = useState(false)
  const [events, setEvents] = useState<BotEvent[] | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const [realDlg, setRealDlg] = useState(false)
  const [typedId, setTypedId] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try { await fn(); onError('') } catch (e) { onError((e as Error).message) } finally { setBusy(false); reload() }
  }
  const loadEvents = useCallback(() => { api.bots.events(bot.id, 50).then((r) => setEvents(r.events)).catch(() => {}) }, [bot.id])
  useEffect(() => { if (events !== null) loadEvents() }, [bot.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  const canStart = bot.state === 'STOPPED' || bot.state === 'PAUSED'
  const canPause = bot.state === 'RUNNING' || bot.state === 'PAUSED_UNCERTAIN'
  const pnl = bot.pnl_today
  return (
    <div className="bot-card" data-testid={`bot-${bot.id}`}>
      <div className="bot-head">
        <b>{bot.strategy}</b> · {bot.symbol} {bot.tf}
        {isRealMode(bot.mode) && <> <span className="badge real">REAL</span></>}
        <span className="muted small"> · {bot.account_id}</span>
      </div>
      <div className={`bot-state ${STATE_CLASS[bot.state] ?? 'muted'}`}>
        {STATE_TEXT[bot.state] ?? bot.state}{bot.resuming ? ' (menunggu syarat lanjut)' : ''}
      </div>
      {describeBot(bot.strategy, bot.params) && <div className="bot-summary small" data-testid="bot-summary">{describeBot(bot.strategy, bot.params)}</div>}
      {bot.state_reason && <div className="bot-reason small">{bot.state_reason}</div>}
      <div className="small muted">
        P/L hari ini: {pnl ? <b className={pnl.total >= 0 ? 'up' : 'down'}>{money(pnl.total)}</b> : '—'}
        {pnl && <> (terealisasi {money(pnl.realized)}, mengambang {money(pnl.floating)})</>} · posisi terbuka {bot.open_count}
      </div>
      <div className="bot-actions">
        {canStart && <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => api.bots.start(bot.id))}>Mulai</Button>}
        {canPause && <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => api.bots.pause(bot.id))}>Jeda</Button>}
        {bot.state === 'BLOCKED_REAL' && bot.allow_real && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => api.bots.unblock(bot.id))}>Buka blokir</Button>
        )}
        {isRealMode(bot.mode) && (bot.allow_real
          ? <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => api.bots.allowReal(bot.id, false))}>Matikan bot di real</Button>
          : <Button variant="danger" size="sm" disabled={busy} onClick={() => { setTypedId(''); setRealDlg(true) }}>Izinkan bot di real</Button>)}
        <Button variant="secondary" size="sm" onClick={() => setEditing((x) => !x)}>Batas</Button>
        <Button variant="secondary" size="sm" onClick={() => setEditingParams((x) => !x)}>Parameter</Button>
        <Button variant="secondary" size="sm" onClick={() => { if (events === null) loadEvents(); else setEvents(null) }}>Kejadian</Button>
        {bot.open_count > 0 && <Button variant="danger" size="sm" onClick={() => setConfirmClose(true)}>Tutup posisi bot</Button>}
        <Button variant="danger" size="sm" disabled={busy} onClick={() => act(() => api.bots.remove(bot.id))}>Hapus</Button>
      </div>
      {editing && <LimitsForm bot={bot} onDone={() => { setEditing(false); reload() }} />}
      {editingParams && <ParamsForm bot={bot} onDone={() => { setEditingParams(false); reload() }} />}
      {events !== null && (
        <ul className="bot-events small">
          {events.length === 0 && <li className="muted">Belum ada kejadian</li>}
          {events.map((e) => <li key={e.id} className={e.kind === 'rejected' || e.kind.includes('error') ? 'warn-t' : ''}>{eventLine(e)}</li>)}
        </ul>
      )}
      {realDlg && (
        <Modal title={`Izinkan bot ${bot.id} di akun REAL`} onClose={() => setRealDlg(false)}>
          <p className="blocked" role="alert">Bot akan mengirim order sungguhan memakai uang Anda tanpa konfirmasi per order.</p>
          <label className="field">Ketik <b>{bot.id}</b> untuk konfirmasi
            <input value={typedId} onChange={(e) => setTypedId(e.target.value)} aria-label="Ketik id bot" autoFocus />
          </label>
          <div className="row-actions">
            <Button variant="danger" size="sm" disabled={busy || typedId !== bot.id}
                    onClick={() => act(async () => { await api.bots.allowReal(bot.id, true, typedId); setRealDlg(false) })}>Izinkan bot di real</Button>
            <Button variant="secondary" size="sm" onClick={() => setRealDlg(false)}>Batal</Button>
          </div>
        </Modal>
      )}
      {confirmClose && (
        <ConfirmDialog title="Tutup semua posisi bot ini?" confirmLabel="Tutup posisi" tone="sell" busy={busy}
                       rows={[{ label: 'Bot', value: `${bot.strategy} · ${bot.symbol}` }, { label: 'Posisi terbuka', value: bot.open_count }]}
                       onClose={() => setConfirmClose(false)}
                       onConfirm={() => act(async () => {
                         const r = await api.bots.closePositions(bot.id)
                         if (r.failed.length) throw new Error(`${r.failed.length} posisi gagal ditutup: ${r.failed[0].error}`)
                         setConfirmClose(false)
                       })}>
          <p className="small muted">Bot tidak otomatis menutup posisi saat dijeda atau dimatikan; tombol ini menutupnya lewat jalur order biasa.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

function NewBot({ listing, accountId, symbol, tf, real, onCreated, onError }: {
  listing: BotListing; accountId: string; symbol: string; tf: Tf; real?: boolean; onCreated: () => void; onError: (m: string) => void
}) {
  const names = Object.keys(listing.defaults.strategies)
  const [strategy, setStrategy] = useState(names[0] ?? 'sma_cross')
  const create = async (params: Record<string, unknown> = listing.defaults.strategies[strategy]) => {
    try {
      await api.bots.create({ strategy, account_id: accountId, symbol, tf, params, limits: listing.defaults.limits })
      onError('')
      onCreated()
    } catch (e) { onError((e as Error).message) }
  }
  const rules = strategy === 'indicator_rules'
  const d = listing.defaults.limits
  const dp = rules ? '' : Object.entries(listing.defaults.strategies[strategy] ?? {}).map(([k, x]) => `${PARAM_LABEL[k] ?? k} ${x}`).join(', ')
  return (
    <div className="bot-new">
      <div className="small muted">
        Bot baru untuk {symbol} {tf} di akun ini. Bawaan: lot ≤ {d.lot_max}, risiko {d.risk_pct}%/order, rugi harian {d.daily_loss_pct}%, ≤ {d.max_positions} posisi. {real ? 'Akun REAL: butuh kunci server + akun, lalu saklar bot.' : 'Akun demo atau real yang sudah diizinkan.'}
        {dp && <> Parameter bawaan: {dp}.</>}
      </div>
      <select value={strategy} onChange={(e) => setStrategy(e.target.value)} aria-label="Strategi">
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      {rules
        ? <RulesForm accountId={accountId} symbol={symbol} tf={tf} submitLabel="Buat bot" onSubmit={async (p) => { await api.bots.create({ strategy, account_id: accountId, symbol, tf, params: p, limits: listing.defaults.limits }); onError(''); onCreated() }} />
        : <Button variant="primary" size="sm" onClick={() => create()}>Buat bot</Button>}
    </div>
  )
}

/** Tab Bot (panel samping): daftar bot, state + alasan, Mulai/Jeda, batas, P/L hari ini, kejadian terakhir. */
export function BotsTab({ accountId, symbol, tf, realAccount }: { accountId: string; symbol: string; tf: Tf; realAccount?: boolean }) {
  const [listing, setListing] = useState<BotListing | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { api.bots.list().then(setListing).catch((e: Error) => setError(e.message)) }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  if (!listing) return <div className="pad muted">{error || 'Memuat bot…'}</div>
  return (
    <div className="bots-tab">
      {realAccount && <div className="real-banner" role="status">REAL — bot di akun ini mengirim order sungguhan bila tiga kunci terbuka</div>}
      {listing.killed && <div className="blocked" role="alert">Saklar mati aktif: semua order bot ditolak server.</div>}
      {error && <p className="error" role="alert" onClick={() => setError('')}>{error}</p>}
      {listing.bots.length === 0 && <div className="small muted pad">Belum ada bot.</div>}
      {listing.bots.map((b) => <BotCard key={b.id} bot={b} reload={load} onError={setError} />)}
      <NewBot listing={listing} accountId={accountId} symbol={symbol} tf={tf} real={realAccount} onCreated={load} onError={setError} />
    </div>
  )
}
