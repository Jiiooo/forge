import { useCallback, useEffect, useRef, useState } from 'react'
import { isRealMode } from '../trading/realKeys'
import {
  api, live, newClientId, sendCommand, type CockpitIdea, type CockpitRow, type OpenRisk, type Side,
} from '../api'
import { Modal } from '../components/Modal'
import { money, parseNum } from '../trading/validate'
import { Button } from '../components/Button'

const STALE_MS = 60_000
const STALE_TEXT = 'Hitung ulang: harga/lot sudah lebih dari 60 detik'

type Result = { state: 'sending' | 'ok' | 'fail' | 'unsure'; text: string }

const num = (v: number | null | undefined, d = 2) => (v == null ? '—' : v.toFixed(d))

/** Risiko terbuka lintas akun (posisi + pending order sampai SL). Rumusnya dihitung server (calc_risk per akun). */
export function OpenRiskBar() {
  const [risk, setRisk] = useState<OpenRisk | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const load = useCallback(() => { api.cockpitOpenRisk().then(setRisk, () => {}) }, [])
  useEffect(() => {
    load()
    const poll = window.setInterval(load, 15_000)
    const off = live.onTrade((e) => {
      if (e.type !== 'positions' && e.type !== 'orders') return
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(load, 1500)  // posisi berubah tiap tick: gabungkan permintaan
    })
    const offResync = live.onResync(load)
    return () => { window.clearInterval(poll); window.clearTimeout(timer.current); off(); offResync() }
  }, [load])
  if (!risk) return <div className="cockpit-risk muted small">Memuat risiko terbuka…</div>
  return (
    <div className="cockpit-risk" aria-label="Risiko terbuka lintas akun">
      <span>Risiko terbuka total <b>{money(risk.total_usd)}</b></span>
      {risk.accounts.map((a) => (
        <span key={a.account_id} className={a.ready ? '' : 'muted'}>
          {a.account_id} <b>{a.ready ? money(a.risk_usd) : '—'}</b>
          {a.no_sl_count > 0 && <span className="warn-t small"> · {a.no_sl_count} tanpa SL (risiko tak terbatas)</span>}
        </span>
      ))}
    </div>
  )
}

export function CockpitPanel({ accountId }: { accountId: string }) {
  const [canonical, setCanonical] = useState('')
  const [known, setKnown] = useState<string[]>([])
  const [side, setSide] = useState<Side>('buy')
  const [etype, setEtype] = useState<'market' | 'limit'>('market')
  const [entry, setEntry] = useState('')
  const [sl, setSl] = useState('')
  const [tp, setTp] = useState('')
  const [riskMode, setRiskMode] = useState<'pct' | 'usd'>('pct')
  const [riskVal, setRiskVal] = useState('1')
  const [calcBusy, setCalcBusy] = useState(false)
  const [error, setError] = useState('')
  const [rows, setRows] = useState<CockpitRow[] | null>(null)
  const [idea, setIdea] = useState<CockpitIdea | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [results, setResults] = useState<Record<string, Result>>({})
  const [sending, setSending] = useState(false)
  const [stale, setStale] = useState(false)
  const cids = useRef<Record<string, string>>({})  // client_id per akun, tetap sama bila baris ditekan ulang

  useEffect(() => {
    api.symbolMap(accountId).then((m) => {
      const names = [...new Set(m.rows.filter((r) => r.status === 'confirmed').map((r) => r.canonical))]
      setKnown(names)
      setCanonical((c) => c || names[0] || '')
    }, () => {})
  }, [accountId])

  // harga/lot hasil Hitung dianggap basi setelah 60 dtk: wajib hitung ulang sebelum kirim
  useEffect(() => {
    setStale(false)
    if (!rows) return
    const t = window.setTimeout(() => setStale(true), STALE_MS)
    return () => window.clearTimeout(t)
  }, [rows])

  const calc = async () => {
    setError('')
    const slV = parseNum(sl), tpV = parseNum(tp), entryV = parseNum(entry), riskV = parseNum(riskVal)
    if (!canonical.trim()) { setError('Isi simbol kanonik'); return }
    if (!slV || Number.isNaN(slV)) { setError('SL wajib diisi'); return }
    if (Number.isNaN(tpV) || Number.isNaN(entryV)) { setError('Isian angka tidak valid'); return }
    if (etype === 'limit' && !entryV) { setError('Entry wajib untuk order limit'); return }
    if (!riskV || riskV <= 0) { setError('Isi risiko'); return }
    const body: CockpitIdea = {
      canonical: canonical.trim().toUpperCase(), side, entry_type: etype, sl: slV,
      risk: riskMode === 'pct' ? { pct: riskV } : { usd: riskV },
    }
    if (etype === 'limit') body.entry = entryV as number
    if (tpV) body.tp = tpV
    setCalcBusy(true)
    try {
      const r = await api.cockpitPreview(body)
      setRows(r.accounts); setIdea(r.idea)
      setChecked(new Set())  // pengguna sendiri yang mencentang akun
      setResults({}); cids.current = {}
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCalcBusy(false)
    }
  }

  const toggle = (id: string) => setChecked((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })

  const selected = (rows ?? []).filter((r) => !r.blocked && checked.has(r.account_id))

  const sendRow = async (r: CockpitRow) => {
    if (!idea || r.lot == null || !r.broker_symbol) return
    const cid = (cids.current[r.account_id] ??= newClientId())
    const request: Record<string, unknown> = { symbol: r.broker_symbol, side: idea.side, type: idea.entry_type, volume: r.lot, sl: idea.sl }
    if (idea.entry_type === 'limit' && idea.entry) request.price = idea.entry
    if (idea.tp) request.tp = idea.tp
    setResults((s) => ({ ...s, [r.account_id]: { state: 'sending', text: 'Mengirim…' } }))
    try {
      const c = await sendCommand(cid, r.account_id, 'open', request, 1)  // tanpa retry otomatis
      const res: Result = c.status === 'REJECTED' ? { state: 'fail', text: `Ditolak: ${c.retcode_text ?? ''}` }
        : c.status === 'UNKNOWN' ? { state: 'unsure', text: 'Status belum pasti — cek tab Jurnal dan terminal' }
        : { state: 'ok', text: `Terkirim (${c.status})` }
      setResults((s) => ({ ...s, [r.account_id]: res }))
    } catch (e) {
      setResults((s) => ({ ...s, [r.account_id]: { state: 'fail', text: `Gagal: ${(e as Error).message}` } }))
    }
  }

  const withLock = async (fn: () => Promise<void>) => {
    setSending(true)
    try { await fn() } finally { setSending(false) }
  }
  const sendOne = (r: CockpitRow) => withLock(() => sendRow(r))
  const sendAll = () => withLock(async () => {
    for (const r of selected) {
      const res = results[r.account_id]
      if (res && (res.state === 'ok' || res.state === 'unsure')) continue
      await sendRow(r)
    }
  })

  return (
    <div className="cockpit">
      <OpenRiskBar />
      <div className="cockpit-form">
        <input list="cockpit-symbols" aria-label="Simbol kanonik" placeholder="Simbol (kanonik)" value={canonical}
               onChange={(e) => setCanonical(e.target.value)} />
        <datalist id="cockpit-symbols">{known.map((k) => <option key={k} value={k} />)}</datalist>
        <div className="seg seg-ctl small-seg">
          <button className={side === 'buy' ? 'on' : ''} onClick={() => setSide('buy')}>BUY</button>
          <button className={side === 'sell' ? 'on' : ''} onClick={() => setSide('sell')}>SELL</button>
        </div>
        <div className="seg seg-ctl small-seg">
          <button className={etype === 'market' ? 'on' : ''} onClick={() => setEtype('market')}>Market</button>
          <button className={etype === 'limit' ? 'on' : ''} onClick={() => setEtype('limit')}>Limit</button>
        </div>
        {etype === 'limit' && <input aria-label="Entry" inputMode="decimal" placeholder="Entry" value={entry} onChange={(e) => setEntry(e.target.value)} />}
        <input aria-label="SL" inputMode="decimal" placeholder="SL" value={sl} onChange={(e) => setSl(e.target.value)} />
        <input aria-label="TP" inputMode="decimal" placeholder="TP (opsional)" value={tp} onChange={(e) => setTp(e.target.value)} />
        <div className="seg seg-ctl small-seg">
          <button className={riskMode === 'pct' ? 'on' : ''} onClick={() => setRiskMode('pct')}>Risiko %</button>
          <button className={riskMode === 'usd' ? 'on' : ''} onClick={() => setRiskMode('usd')}>Risiko $</button>
        </div>
        <input aria-label="Nilai risiko" inputMode="decimal" value={riskVal} onChange={(e) => setRiskVal(e.target.value)} />
        <Button variant="primary" size="sm" onClick={calc} disabled={calcBusy}>{calcBusy ? 'Menghitung…' : 'Hitung'}</Button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {rows && (
        <>
          <table className="tt cockpit-table">
            <thead><tr><th /><th>Akun</th><th>Simbol</th><th>Entry</th><th>Lot</th><th>Risiko $</th><th>Margin</th>
              <th>Free sesudah</th><th>Spread</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.account_id} className={r.blocked ? 'blocked' : ''}>
                  <td><input type="checkbox" aria-label={`Pilih ${r.account_id}`} disabled={!!r.blocked}
                             checked={!r.blocked && checked.has(r.account_id)} onChange={() => toggle(r.account_id)} /></td>
                  <td>{r.label}{isRealMode(r.mode) && <> <span className="badge real">REAL</span></>}</td>
                  {r.blocked ? <td colSpan={7} className="muted left">Diblokir: {r.blocked}</td> : (
                    <>
                      <td>{r.broker_symbol}</td><td>{num(r.entry, 5)}</td><td>{r.lot}</td>
                      <td>{num(r.risk_usd)} <span className="muted small">({num(r.risk_pct_real)}%)</span></td>
                      <td>{num(r.margin)}</td><td>{num(r.free_margin_after)}</td><td>{num(r.spread_points, 1)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="cockpit-actions">
            <Button variant="primary" size="sm" disabled={selected.length === 0 || sending || stale} onClick={() => setConfirming(true)}>
              Kirim ke {selected.length} akun
            </Button>
            {stale && <span className="warn-t small" role="status">{STALE_TEXT}</span>}
          </div>
        </>
      )}
      {confirming && idea && (
        <Modal title="Konfirmasi order ke beberapa akun" onClose={() => { if (!sending) setConfirming(false) }}>
          <div className="cockpit-confirm">
            {selected.some((r) => isRealMode(r.mode)) && <p className="real-banner" role="status">REAL — ada akun real di daftar ini; order memakai uang sungguhan</p>}
            {selected.map((r) => {
              const res = results[r.account_id]
              const done = res?.state === 'ok' || res?.state === 'unsure'
              return (
                <div key={r.account_id} className="cockpit-crow" data-testid={`confirm-${r.account_id}`}>
                  <div>
                    <b>{r.label}</b>{isRealMode(r.mode) && <> <span className="badge real">AKUN REAL</span></>} <span className={`side-b ${idea.side}`}>{idea.side.toUpperCase()}</span> {r.lot} lot {r.broker_symbol}
                    <div className="muted small">
                      {idea.entry_type === 'limit' ? `limit ${idea.entry}` : `market (~${num(r.entry, 5)})`} · SL {idea.sl} · TP {idea.tp ?? '—'} · risiko {money(r.risk_usd ?? 0)}
                    </div>
                    {res && <div className={`small ${res.state === 'ok' ? 'up' : res.state === 'sending' ? 'muted' : 'down'}`} role="status">{res.text}</div>}
                  </div>
                  <Button variant="primary" size="sm" disabled={sending || done || stale} onClick={() => sendOne(r)}
                          aria-label={`Konfirmasi ${r.account_id}`}>{done ? 'Selesai' : 'Konfirmasi'}</Button>
                </div>
              )
            })}
            {stale && <p className="warn-t small" role="status">{STALE_TEXT}</p>}
            <div className="confirm-actions">
              <Button variant="secondary" size="sm" disabled={sending} onClick={() => setConfirming(false)}>Tutup</Button>
              <Button variant="primary" size="sm" disabled={sending || stale || selected.length === 0} onClick={sendAll}>
                {sending ? 'Mengirim…' : 'Konfirmasi semua yang dicentang'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
