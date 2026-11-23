import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  api, newClientId, sendCommand, type Command, type CommandKind, type Deal, type PendingOrder, type Position,
  type SymbolSpec,
} from '../api'
import { Layers, X } from 'lucide-react'
import { useLongPress } from '../chart/useLongPress'
import { lazyView } from '../lazyView'
import { BulkMenu } from './BulkMenu'
import { bulkMenuItems, bulkTargets, type BulkSpec } from './bulk'
import { ConfirmDialog } from './ConfirmDialog'
import type { TradingState } from './useTrading'
import { checkSlTp, fmt, money, parseNum, roundLot } from './validate'

// T16-2: panel Risk dan dialog Bulk dimuat saat pertama dibuka.
const CockpitPanel = lazyView(() => import('../cockpit/CockpitPanel').then((m) => ({ default: m.CockpitPanel })))
const BulkDialog = lazyView(() => import('./BulkDialog').then((m) => ({ default: m.BulkDialog })))

export type TradeTab = 'positions' | 'orders' | 'history' | 'journal' | 'alerts' | 'drawings' | 'cockpit' | 'accounts'

const TABS: [TradeTab, string][] = [
  ['positions', 'Posisi'], ['orders', 'Order'], ['history', 'Riwayat'], ['journal', 'Jurnal'], ['alerts', 'Alert'], ['drawings', 'Gambar'], ['cockpit', 'Cockpit'], ['accounts', 'Akun'],
]
const KIND_TEXT: Record<CommandKind, string> = {
  open: 'Buka', close: 'Tutup', modify_sltp: 'Ubah SL/TP', modify_pending: 'Ubah order', cancel_pending: 'Batal order', close_by: 'Close by',
}
const STATUS_CLASS: Record<string, string> = { FILLED: 'up', PLACED: 'up', DONE: 'up', REJECTED: 'down', UNKNOWN: 'warn-t', NOT_EXECUTED: 'muted' }

interface Props {
  accountId: string
  state: TradingState
  digits: (symbol: string) => number
  display: (symbol: string) => string
  canTrade: boolean
  tab?: TradeTab
  accountsPanel: ReactNode
  drawingsPanel?: ReactNode                 // pohon objek gambar (Tahap 3)
  alertsPanel?: ReactNode                   // tab Alert (Tahap 4)
  alertCount?: number                       // badge jumlah alert aktif
  replayJournal?: ReactNode                 // sesi replay tersimpan (Tahap 4), di bawah jurnal perintah
  chartSymbol?: string                      // T11: simbol konteks Bulk bila tidak ada baris yang diklik
  bulkLock?: string                         // T11: alasan Bulk nonaktif (mis. saat replay)
}

type Action =
  | { kind: 'close'; pos: Position }
  | { kind: 'modify_sltp'; pos: Position }
  | { kind: 'modify_pending'; ord: PendingOrder }
  | { kind: 'cancel_pending'; ord: PendingOrder }

export function TradeTabs({ accountId, state, digits, display, canTrade, tab: forced, accountsPanel, drawingsPanel, replayJournal, alertsPanel, alertCount = 0, chartSymbol, bulkLock }: Props) {
  const [tab, setTab] = useState<TradeTab>('positions')
  const [action, setAction] = useState<Action | null>(null)
  const active = forced ?? tab
  const unknown = state.commands.filter((c) => c.status === 'UNKNOWN').length
  const a = state.account
  const [bulkMenu, setBulkMenu] = useState<{ x: number; y: number; symbol?: string } | null>(null)
  const [bulkSpec, setBulkSpec] = useState<BulkSpec | null>(null)
  const [bulkRunning, setBulkRunning] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const bulkOn = (active === 'positions' || active === 'orders')
  const bulkReason = !canTrade ? 'Akun belum bisa trading' : bulkLock ?? (bulkRunning ? 'Bulk lain masih berjalan' : undefined)
  const openBulk = (x: number, y: number, target?: EventTarget | null) => {
    const row = (target as HTMLElement | null)?.closest?.('tr[data-symbol]') as HTMLElement | null
    setBulkMenu({ x, y, symbol: row?.dataset.symbol || chartSymbol })
  }
  useLongPress(bodyRef, (x, y) => { if (bulkOn) openBulk(x, y, document.elementFromPoint(x, y)) }, bulkOn)

  return (
    <section className="trade" aria-label="Posisi dan order">
      <div className="btabs" role="tablist" aria-label="Panel bawah">
        {TABS.filter(([id]) => (id !== 'drawings' || drawingsPanel) && (id !== 'alerts' || alertsPanel)).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={active === id} className={active === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'positions' && state.positions.length > 0 && <span className="cnt">{state.positions.length}</span>}
            {id === 'orders' && state.orders.length > 0 && <span className="cnt">{state.orders.length}</span>}
            {id === 'alerts' && alertCount > 0 && <span className="cnt">{alertCount}</span>}
            {id === 'journal' && unknown > 0 && <span className="cnt warn-bg">{unknown}</span>}
          </button>
        ))}
        {bulkOn && (
          <button className="bulk-btn" aria-haspopup="menu" title={bulkReason ?? 'Aksi massal: tutup/hapus banyak sekaligus'}
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setBulkMenu({ x: r.left, y: r.bottom + 4, symbol: chartSymbol }) }}>
            <Layers size={14} aria-hidden /> Bulk
          </button>
        )}
        <span className="grow" />
        {a && (
          <span className="acctsum" aria-label="Ringkasan akun">
            <span>Balance <b>{money(a.balance)}</b></span>
            <span>Equity <b>{money(a.equity)}</b></span>
            <span className="hide-m">Margin <b>{money(a.margin)}</b></span>
            <span className="hide-m">Free <b>{money(a.margin_free)}</b></span>
            <span>P/L <b className={a.profit >= 0 ? 'up' : 'down'}>{money(a.profit)}</b></span>
          </span>
        )}
      </div>
      <div className="bbody" ref={bodyRef} onContextMenu={(e) => { if (!bulkOn) return; e.preventDefault(); openBulk(e.clientX, e.clientY, e.target) }}>
        {active === 'positions' && <PositionsTable list={state.positions} digits={digits} display={display}
                                                   canTrade={canTrade} onAction={setAction} />}
        {active === 'orders' && <OrdersTable list={state.orders} digits={digits} display={display}
                                             canTrade={canTrade} onAction={setAction} />}
        {active === 'history' && <HistoryTable accountId={accountId} digits={digits} display={display} />}
        {active === 'journal' && <><Journal commands={state.commands} display={display} />{replayJournal}</>}
        {active === 'alerts' && alertsPanel}
        {active === 'drawings' && drawingsPanel}
        {active === 'cockpit' && <CockpitPanel accountId={accountId} />}
        {active === 'accounts' && accountsPanel}
      </div>
      {bulkMenu && (
        <BulkMenu x={bulkMenu.x} y={bulkMenu.y} onClose={() => setBulkMenu(null)} onPick={setBulkSpec}
                  items={bulkMenuItems(state.positions, state.orders, { symbol: bulkMenu.symbol }, { hedging: a?.margin_mode === 'hedging', lock: bulkReason, display })} />
      )}
      {bulkSpec && (() => {
        const { targets, botExcluded } = bulkTargets(bulkSpec, state.positions, state.orders)
        return <BulkDialog accountId={accountId} spec={bulkSpec} targets={targets} botExcluded={botExcluded}
                           real={a?.trade_mode !== 'demo'} display={display} digits={digits} onRunning={setBulkRunning}
                           onClose={() => setBulkSpec(null)} />
      })()}
      {action && <ActionDialog accountId={accountId} action={action} digits={digits} display={display}
                               onClose={() => setAction(null)} />}
    </section>
  )
}

function PositionsTable({ list, digits, display, canTrade, onAction }: {
  list: Position[]; digits: (s: string) => number; display: (s: string) => string; canTrade: boolean
  onAction: (a: Action) => void
}) {
  if (!list.length) return <div className="empty">Tidak ada posisi terbuka</div>
  return (
    <table className="tt">
      <thead><tr><th>Simbol</th><th>Arah</th><th>Lot</th><th>Buka</th><th>Sekarang</th><th>SL</th><th>TP</th>
        <th className="hide-m">Swap</th><th>P/L</th><th /></tr></thead>
      <tbody>
        {list.map((p) => {
          const d = digits(p.symbol)
          return (
            <tr key={p.ticket} data-symbol={p.symbol}>
              <td>{display(p.symbol)} <span className="muted small hide-m">#{p.ticket}</span></td>
              <td><span className={`side-b ${p.side}`}>{p.side.toUpperCase()}</span></td>
              <td>{p.volume}</td>
              <td>{fmt(p.price_open, d)}</td>
              <td>{fmt(p.price_current, d)}</td>
              <td>{p.sl ? fmt(p.sl, d) : '—'}</td>
              <td>{p.tp ? fmt(p.tp, d) : '—'}</td>
              <td className="hide-m">{money(p.swap)}</td>
              <td className={p.profit >= 0 ? 'up' : 'down'}>{money(p.profit)}</td>
              <td className="acts">
                <button className="x" disabled={!canTrade} onClick={() => onAction({ kind: 'modify_sltp', pos: p })}
                        aria-label={`Ubah SL/TP ${p.ticket}`}>SL/TP</button>
                <button className="x close" disabled={!canTrade} onClick={() => onAction({ kind: 'close', pos: p })}
                        aria-label={`Tutup ${p.ticket}`}><X size={14} aria-hidden /></button>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function OrdersTable({ list, digits, display, canTrade, onAction }: {
  list: PendingOrder[]; digits: (s: string) => number; display: (s: string) => string; canTrade: boolean
  onAction: (a: Action) => void
}) {
  if (!list.length) return <div className="empty">Tidak ada pending order</div>
  return (
    <table className="tt">
      <thead><tr><th>Simbol</th><th>Tipe</th><th>Lot</th><th>Harga</th><th>SL</th><th>TP</th><th /></tr></thead>
      <tbody>
        {list.map((o) => {
          const d = digits(o.symbol)
          return (
            <tr key={o.ticket} data-symbol={o.symbol}>
              <td>{display(o.symbol)} <span className="muted small hide-m">#{o.ticket}</span></td>
              <td><span className={`side-b ${o.side}`}>{o.side.toUpperCase()} {o.type.toUpperCase()}</span></td>
              <td>{o.volume}</td>
              <td>{fmt(o.price_open, d)}</td>
              <td>{o.sl ? fmt(o.sl, d) : '—'}</td>
              <td>{o.tp ? fmt(o.tp, d) : '—'}</td>
              <td className="acts">
                <button className="x" disabled={!canTrade || o.type === 'other' || o.type === 'stop_limit'} onClick={() => onAction({ kind: 'modify_pending', ord: o })}
                        aria-label={`Ubah order ${o.ticket}`}>Ubah</button>
                <button className="x close" disabled={!canTrade} onClick={() => onAction({ kind: 'cancel_pending', ord: o })}
                        aria-label={`Batal order ${o.ticket}`}><X size={14} aria-hidden /></button>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

const RANGES: [string, number][] = [['Hari ini', 0], ['7 hari', 7], ['30 hari', 30], ['90 hari', 90]]

function HistoryTable({ accountId, digits, display }: { accountId: string; digits: (s: string) => number; display: (s: string) => string }) {
  const [days, setDays] = useState(0)
  const [deals, setDeals] = useState<Deal[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setDeals(null); setError('')
    const to = Date.now()
    const start = new Date(); start.setHours(0, 0, 0, 0)
    const from = days === 0 ? start.getTime() : to - days * 86_400_000
    api.history(accountId, from, to).then((r) => setDeals(r.deals.slice().reverse()), (e: Error) => setError(e.message))
  }, [accountId, days])
  return (
    <>
      <div className="seg seg-ctl small-seg">
        {RANGES.map(([label, d]) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{label}</button>)}
      </div>
      {error && <div className="empty error">{error}</div>}
      {!error && deals === null && <div className="empty">Memuat…</div>}
      {deals?.length === 0 && <div className="empty">Belum ada deal di rentang ini</div>}
      {!!deals?.length && (
        <table className="tt">
          <thead><tr><th>Waktu</th><th>Simbol</th><th>Arah</th><th>Masuk/Keluar</th><th>Lot</th><th>Harga</th><th>P/L</th></tr></thead>
          <tbody>
            {deals.map((d) => (
              <tr key={d.ticket}>
                <td>{new Date(d.time_ms).toLocaleString('id-ID')}</td>
                <td>{display(d.symbol)}</td>
                <td><span className={`side-b ${d.side}`}>{d.side.toUpperCase()}</span></td>
                <td>{d.entry === 'in' ? 'Masuk' : d.entry === 'out' ? 'Keluar' : d.entry}</td>
                <td>{d.volume}</td>
                <td>{fmt(d.price, digits(d.symbol))}</td>
                <td className={d.profit >= 0 ? 'up' : 'down'}>{money(d.profit + d.swap + d.commission)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

export function Journal({ commands, display }: { commands: Command[]; display: (s: string) => string }) {
  const unknown = commands.filter((c) => c.status === 'UNKNOWN')
  const rest = commands.filter((c) => c.status !== 'UNKNOWN')
  if (!commands.length) return <div className="empty">Belum ada perintah</div>
  return (
    <div className="jour">
      {unknown.map((c) => <UnknownRow key={c.client_id} c={c} display={display} />)}
      {rest.map((c) => (
        <div key={c.client_id} className="jrow">
          <time>{new Date(c.created_at).toLocaleTimeString('id-ID')}</time>
          <span>{describe(c, display)}</span>
          <b className={STATUS_CLASS[c.status] ?? ''}>{c.status}</b>
          {c.retcode_text && <span className="muted">{c.retcode_text}</span>}
          {c.resolved_by === 'user' && <span className="tag">dikonfirmasi pengguna</span>}
        </div>
      ))}
    </div>
  )
}

function describe(c: Command, display: (s: string) => string): string {
  const r = c.request
  const parts = [KIND_TEXT[c.kind], r.side ? String(r.side).toUpperCase() : '', r.type && r.type !== 'market' ? r.type : '',
                 r.volume ?? '', display(String(r.symbol ?? '')), r.ticket ? `#${r.ticket}` : '']
  return parts.filter(Boolean).join(' ')
}

/** Desain: perintah UNKNOWN tampil di atas dengan tombol konfirmasi; "Sudah tereksekusi" wajib memilih tiket (R3-5). */
function UnknownRow({ c, display }: { c: Command; display: (s: string) => string }) {
  const [ticket, setTicket] = useState(c.candidates[0]?.ticket ? String(c.candidates[0].ticket) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const resolve = async (executed: boolean) => {
    setBusy(true); setError('')
    try {
      const t = executed ? Number(ticket) : undefined
      if (executed && !(t && Number.isInteger(t) && t > 0)) { setError('Pilih atau ketik tiket yang tereksekusi'); return }
      await api.resolve(c.client_id, executed, t)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="unknown" role="alert">
      <b className="warn-t">Status order belum pasti — cek posisi di terminal</b>
      <div>{describe(c, display)} · <span className="muted">{c.retcode_text}</span></div>
      <div className="row-inline">
        {c.candidates.length > 0 ? (
          <select value={ticket} onChange={(e) => setTicket(e.target.value)} aria-label="Tiket kandidat">
            {c.candidates.map((k) => <option key={k.ticket} value={k.ticket}>#{k.ticket} {k.source ?? ''} {k.volume ?? ''}</option>)}
            <option value="">lainnya…</option>
          </select>
        ) : null}
        {(c.candidates.length === 0 || ticket === '') && (
          <input placeholder="Tiket order/posisi" inputMode="numeric" value={ticket} onChange={(e) => setTicket(e.target.value)}
                 aria-label="Tiket" />
        )}
        <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => resolve(true)}>Sudah tereksekusi</button>
        <button className="btn btn--secondary btn--sm" disabled={busy} onClick={() => resolve(false)}>Tidak tereksekusi</button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

function ActionDialog({ accountId, action, digits, display, onClose }: {
  accountId: string; action: Action; digits: (s: string) => number; display: (s: string) => string; onClose: () => void
}) {
  const target = action.kind === 'close' || action.kind === 'modify_sltp' ? action.pos : action.ord
  const d = digits(target.symbol)
  const [cid] = useState(newClientId)  // satu client_id per dialog: kirim ulang tidak membuat perintah ganda
  const [spec, setSpec] = useState<SymbolSpec | null>(null)
  const [volume, setVolume] = useState(String(target.volume))
  const [price, setPrice] = useState(String(target.price_open))
  const [sl, setSl] = useState(target.sl ? String(target.sl) : '')
  const [tp, setTp] = useState(target.tp ? String(target.tp) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { api.symbolInfo(accountId, target.symbol).then(setSpec, () => {}) }, [accountId, target.symbol])

  const submit = async () => {
    setError('')
    const req: Record<string, unknown> = { symbol: target.symbol, ticket: target.ticket }
    const slV = parseNum(sl), tpV = parseNum(tp), pV = parseNum(price), vV = parseNum(volume)
    if ([slV, tpV, pV, vV].some((v) => Number.isNaN(v))) { setError('Isian angka tidak valid'); return }
    if (action.kind === 'close') {
      if (!vV || vV <= 0 || vV > target.volume + 1e-9) { setError(`Lot tutup harus 0 < lot ≤ ${target.volume}`); return }
      req.side = action.pos.side
      req.volume = spec ? roundLot(vV, spec) : vV
    } else if (action.kind === 'modify_sltp') {
      req.side = action.pos.side
      const ref = action.pos.price_current
      const err = checkSlTp(action.pos.side, slV, tpV, ref, spec ? spec.trade_stops_level * spec.point : 0)
      if (err) { setError(err); return }
      req.sl = slV ?? 0; req.tp = tpV ?? 0
    } else if (action.kind === 'modify_pending') {
      if (!pV) { setError('Harga wajib diisi'); return }
      req.side = action.ord.side; req.price = pV; req.sl = slV ?? 0; req.tp = tpV ?? 0
    }
    setBusy(true)
    try {
      const c = await sendCommand(cid, accountId, action.kind, req)
      if (c.status === 'REJECTED') setError(c.retcode_text ?? 'Ditolak')
      else onClose()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title = { close: 'Tutup posisi', modify_sltp: 'Ubah SL/TP', modify_pending: 'Ubah pending order', cancel_pending: 'Batalkan order' }[action.kind]
  const rows = [
    { label: 'Simbol', value: `${display(target.symbol)} #${target.ticket}` },
    { label: 'Arah', value: <span className={`side-b ${target.side}`}>{target.side.toUpperCase()}</span> },
    { label: 'Lot', value: target.volume },
    { label: 'Harga buka', value: fmt(target.price_open, d) },
  ]
  if (action.kind === 'close') rows.push({ label: 'P/L sekarang', value: money(action.pos.profit) })
  return (
    <ConfirmDialog title={title} rows={rows} busy={busy} error={error} onClose={onClose} onConfirm={submit}
                   tone={action.kind === 'close' || action.kind === 'cancel_pending' ? 'sell' : 'neutral'}
                   confirmLabel={action.kind === 'close' ? 'Tutup' : action.kind === 'cancel_pending' ? 'Batalkan' : 'Simpan'}>
      {action.kind === 'close' && (
        <div className="fld"><label htmlFor="ad-vol">Lot tutup</label>
          <input id="ad-vol" inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} /></div>
      )}
      {action.kind === 'modify_pending' && (
        <div className="fld"><label htmlFor="ad-price">Harga</label>
          <input id="ad-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
      )}
      {(action.kind === 'modify_sltp' || action.kind === 'modify_pending') && (
        <>
          <div className="fld"><label htmlFor="ad-sl">SL</label>
            <input id="ad-sl" inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="kosong = hapus" /></div>
          <div className="fld"><label htmlFor="ad-tp">TP</label>
            <input id="ad-tp" inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="kosong = hapus" /></div>
        </>
      )}
    </ConfirmDialog>
  )
}
