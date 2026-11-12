import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import {
  api, live, newClientId, sendCommand, type CalcResult, type Command, type OrderType, type Quote, type Side,
  type RealKeys, type SymbolSpec, type TradeSettings,
} from '../api'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import { ConfirmDialog } from './ConfirmDialog'
import { blockingCommand } from './useTrading'
import { isRealMode, missingKeys, tradeUnlocked } from './realKeys'
import { decimalsOf, fmt, money, parseNum, roundLot, validateDraft, type Draft } from './validate'

const STATUS_TEXT: Record<string, string> = {
  QUEUED: 'Dalam antrian', SENDING: 'Mengirim…', FILLED: 'Tereksekusi', PLACED: 'Order terpasang', DONE: 'Selesai',
  REJECTED: 'Ditolak', NOT_EXECUTED: 'Tidak terkirim', UNKNOWN: 'Status belum pasti — cek tab Jurnal',
}

/** Dari menu klik kanan chart (T10-1): hanya mengisi tipe + harga; tidak pernah mengirim. Diabaikan bila akun/simbol tidak cocok. */
export interface OrderPrefill { accountId: string; symbol: string; side: Side; type: Exclude<OrderType, 'market'>; price: number; nonce: number }

interface Props {
  prefill?: OrderPrefill | null
  accountId: string
  symbol: string
  label: string
  tradeMode: string | null
  realKeys?: RealKeys | null            // T7A-5: kunci akun real; tanpa ini hanya demo yang boleh
  ready: boolean
  commands: Command[]
  settings: TradeSettings | null
  onSettings: (v: Partial<TradeSettings>) => void
  accountName?: string                  // T13A-2: judul `Order · SIMBOL · NamaAkun` (slot aktif)
  flashKey?: string                     // berubah (slot aktif ganti) → judul berkedip
  lockedReason?: string                 // mis. "Chart sedang replay": tombol order nonaktif
}

export function OrderPanel({ prefill, accountId, symbol, label, tradeMode, realKeys, ready, commands, settings, onSettings, lockedReason, accountName, flashKey }: Props) {
  const [spec, setSpec] = useState<SymbolSpec | null>(null)
  const [quote, setQuote] = useState<{ bid: number; ask: number } | null>(null)
  const [type, setType] = useState<OrderType>('market')
  const [lot, setLot] = useState('0.01')
  const [price, setPrice] = useState('')
  const [sl, setSl] = useState('')
  const [tp, setTp] = useState('')
  const [riskPct, setRiskPct] = useState('1')
  const [risk, setRisk] = useState<CalcResult | null>(null)
  const [confirm, setConfirm] = useState<{ draft: Draft; cid: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [last, setLast] = useState<{ cid: string; text: string } | null>(null)
  const [sheet, setSheet] = useState<0 | 1 | 2>(0)  // lembar bawah di HP: tertutup / setengah / penuh
  const open = sheet > 0
  const grab = useRef<{ y: number; moved: boolean } | null>(null)
  const sheetDown = (e: RPointerEvent<HTMLButtonElement>) => { grab.current = { y: e.clientY, moved: false }; e.currentTarget.setPointerCapture?.(e.pointerId) }
  const sheetUp = (e: RPointerEvent<HTMLButtonElement>) => {
    const g = grab.current
    grab.current = null
    if (!g) return
    const dy = e.clientY - g.y
    if (Math.abs(dy) < 24) return   // ketukan biasa ditangani onClick
    g.moved = true
    suppress.current = true
    setSheet((v) => (dy < 0 ? Math.min(2, v + 1) : Math.max(0, v - 1)) as 0 | 1 | 2)
  }
  const suppress = useRef(false)
  const [hint, setHint] = useState('')
  const seenNonce = useRef<number | null>(null)
  const panel = useRef<HTMLElement>(null)

  useEffect(() => {
    setSpec(null); setQuote(null); setRisk(null); setError(''); setPrice(''); setSl(''); setTp(''); setHint('')
    if (!accountId || !symbol || !ready) return
    api.symbolInfo(accountId, symbol).then((s) => {
      setSpec(s)
      setQuote((q) => q ?? { bid: s.bid, ask: s.ask })
      setLot((v) => String(roundLot(parseNum(v) ?? s.volume_min, s)))
    }, (e: Error) => setError(e.message))
    return live.subscribeQuotes(accountId, symbol, (q: Quote) => setQuote({ bid: q.bid, ask: q.ask }))
  }, [accountId, symbol, ready])

  useEffect(() => {   // R1: hanya prefill baru (nonce) yang cocok akun + simbol saat ini; efek reset di bawah berjalan lebih dulu saat simbol berubah
    if (!prefill || prefill.nonce === seenNonce.current) return
    seenNonce.current = prefill.nonce
    if (prefill.accountId !== accountId || prefill.symbol !== symbol) return
    setType(prefill.type)
    setPrice(String(prefill.price))
    setHint(`Dari chart: ${prefill.side.toUpperCase()} ${prefill.type} @ ${prefill.price} — tekan ${prefill.side.toUpperCase()} untuk meninjau`)
    setSheet((v) => (v === 0 ? 1 : v))
    window.setTimeout(() => panel.current?.querySelector<HTMLElement>('#op-price')?.focus(), 30)   // input harga baru muncul setelah render
  }, [prefill, accountId, symbol])

  const digits = spec?.digits ?? 5
  const isDemo = tradeMode === 'demo'
  const isReal = isRealMode(tradeMode)
  const unlocked = tradeUnlocked(tradeMode, realKeys)
  const blocking = blockingCommand(commands, symbol)
  const lastCmd = last ? commands.find((c) => c.client_id === last.cid) : undefined
  const volume = parseNum(lot) ?? NaN
  const slV = parseNum(sl), tpV = parseNum(tp), priceV = parseNum(price)
  const refPrice = type === 'market' ? (quote ? (quote.bid + quote.ask) / 2 : undefined) : priceV

  // risiko $ untuk SL yang diisi (order_calc_profit di akun ini), ditunda 400 ms setelah mengetik
  useEffect(() => {
    setRisk(null)
    if (!spec || !refPrice || !slV || !Number.isFinite(volume) || volume <= 0 || slV === refPrice) return
    const side: Side = slV < refPrice ? 'buy' : 'sell'
    const t = window.setTimeout(() => {
      api.calc({ account_id: accountId, symbol, side, price: refPrice, sl: slV, volume }).then(setRisk, () => {})
    }, 400)
    return () => window.clearTimeout(t)
    // refPrice market bergerak setiap tick; hitung ulang hanya saat isian berubah
  }, [accountId, symbol, spec, type, price, sl, lot])  // eslint-disable-line react-hooks/exhaustive-deps

  const stepLot = (dir: 1 | -1) => {
    if (!spec) return
    setLot(String(roundLot((Number.isFinite(volume) ? volume : spec.volume_min) + dir * spec.volume_step, spec)))
  }

  const lotFromRisk = () => {
    const pct = parseNum(riskPct)
    if (!spec || !refPrice || !slV || !pct || pct <= 0) { setError('Isi harga, SL, dan % risiko dulu'); return }
    const side: Side = slV < refPrice ? 'buy' : 'sell'
    api.calc({ account_id: accountId, symbol, side, price: refPrice, sl: slV, risk_pct: pct }).then((r) => {
      setRisk(r)
      if (r.note) setError(r.note)
      else { setError(''); setLot(String(r.volume)) }
    }, (e: Error) => setError(e.message))
  }

  const draftFor = (side: Side): Draft => ({ side, type, volume, price: type === 'market' ? undefined : priceV, sl: slV, tp: tpV })

  const click = (side: Side) => {
    setError('')
    if (!spec || !quote) return
    if ([slV, tpV, priceV].some((v) => Number.isNaN(v))) { setError('Isian angka tidak valid'); return }
    const d = draftFor(side)
    const err = validateDraft(d, spec, quote.bid, quote.ask, settings?.max_lot ?? Infinity)
    if (err) { setError(err); return }
    const job = { draft: d, cid: newClientId() }  // client_id dibuat sekali; dipakai ulang bila POST diulang
    if (settings?.one_click && isDemo) send(job)
    else setConfirm(job)
  }

  const send = async ({ draft, cid }: { draft: Draft; cid: string }) => {
    setBusy(true)
    setError('')
    const request: Record<string, unknown> = { symbol, side: draft.side, type: draft.type, volume: draft.volume }
    if (draft.price) request.price = draft.price
    if (draft.sl) request.sl = draft.sl
    if (draft.tp) request.tp = draft.tp
    try {
      const c = await sendCommand(cid, accountId, 'open', request)
      setLast({ cid, text: `${draft.side.toUpperCase()} ${draft.volume} ${label}` })
      setConfirm(null)
      if (c.status === 'REJECTED') setError(c.retcode_text ?? 'Ditolak')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const spread = quote && spec ? Math.round((quote.ask - quote.bid) / spec.point) : null
  const disabled = !ready || !spec || !quote || busy || !!blocking || !unlocked || !!lockedReason
  const confirmRows = useMemo(() => {
    if (!confirm) return []
    const d = confirm.draft
    return [
      { label: 'Akun', value: <><span className={`badge ${isDemo ? 'demo' : 'real'}`}>{isDemo ? 'DEMO' : isReal ? 'AKUN REAL' : (tradeMode ?? '?').toUpperCase()}</span> {accountId}</> },
      { label: 'Simbol', value: label },
      { label: 'Arah', value: <span className={`side-b ${d.side}`}>{d.side.toUpperCase()} {d.type === 'market' ? 'market' : d.type}</span> },
      { label: 'Lot', value: d.volume },
      { label: 'Harga', value: d.type === 'market' ? `market (${fmt(d.side === 'buy' ? quote?.ask : quote?.bid, digits)})` : fmt(d.price, digits) },
      { label: 'SL / TP', value: `${d.sl ? fmt(d.sl, digits) : '—'} / ${d.tp ? fmt(d.tp, digits) : '—'}` },
      { label: 'Risiko', value: risk && d.sl ? `${money(risk.risk_money)} ${risk.currency} (${risk.risk_pct}%)` : d.sl ? '…' : 'tanpa SL' },
    ]
  }, [confirm, risk, quote, digits, label, accountId, isDemo, isReal, tradeMode])

  return (
    <section ref={panel} className={`order-panel ${open ? 'open' : ''} ${sheet === 2 ? 'full' : ''}`} aria-label="Panel order">
      <button className="sheet-handle" onPointerDown={sheetDown} onPointerUp={sheetUp} onPointerCancel={() => { grab.current = null }}
              onClick={() => { if (suppress.current) { suppress.current = false; return } setSheet((v) => (v ? 0 : 1)) }} aria-expanded={open}>
        {open ? <><ChevronDown size={16} aria-hidden /> Tutup panel order</> : <><ChevronUp size={16} aria-hidden /> Order</>}
      </button>
      <div className="op-sym">
        {accountName ? <b key={flashKey} className={flashKey ? 'op-flash' : undefined}>Order · {label} · {accountName}</b> : <b>{label}</b>}
        <span className="muted small">{spread == null ? '' : `spread ${spread}`}</span>
      </div>
      {lockedReason && <p className="blocked" role="alert">{lockedReason}</p>}
      {isReal && <p className="real-banner" role="status">REAL — order memakai uang sungguhan</p>}
      {!unlocked && tradeMode && (
        <p className="blocked" role="alert">
          Order diblokir untuk akun ini ({tradeMode.toUpperCase()}){isReal ? `: ${missingKeys(realKeys).join('; ')}` : ''}
        </p>
      )}
      <div className="seg seg-ctl" role="tablist" aria-label="Tipe order">
        {(['market', 'limit', 'stop'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={type === t} className={type === t ? 'on' : ''} onClick={() => { setType(t); setHint('') }}>
            {t === 'market' ? 'Market' : t === 'limit' ? 'Limit' : 'Stop'}
          </button>
        ))}
      </div>
      <div className="bs">
        <button className="btn btn--sell bs-btn sell" disabled={disabled} onClick={() => click('sell')} aria-label="SELL">
          <small>SELL</small><b className="mono">{fmt(quote?.bid, digits)}</b>
        </button>
        <span className="spr">{spread ?? ''}</span>
        <button className="btn btn--buy bs-btn buy" disabled={disabled} onClick={() => click('buy')} aria-label="BUY">
          <small>BUY</small><b className="mono">{fmt(quote?.ask, digits)}</b>
        </button>
      </div>
      <div className="fld">
        <label htmlFor="op-lot">Lot</label>
        <div className="stepper">
          <button className="icon-btn" onClick={() => stepLot(-1)} aria-label="Kurangi lot"><Minus size={14} aria-hidden /></button>
          <input id="op-lot" inputMode="decimal" value={lot} onChange={(e) => setLot(e.target.value)}
                 onBlur={() => spec && Number.isFinite(volume) && setLot(String(roundLot(volume, spec)))} />
          <button className="icon-btn" onClick={() => stepLot(1)} aria-label="Tambah lot"><Plus size={14} aria-hidden /></button>
        </div>
      </div>
      {hint && type !== 'market' && <p className="small muted" role="status">{hint}</p>}
      {type !== 'market' && (
        <div className="fld">
          <label htmlFor="op-price">Harga</label>
          <input id="op-price" inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); setHint('') }} placeholder={fmt(quote?.bid, digits)} />
        </div>
      )}
      <div className="fld">
        <label htmlFor="op-sl">SL</label>
        <input id="op-sl" inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="kosong = tanpa SL" />
      </div>
      <div className="fld">
        <label htmlFor="op-tp">TP</label>
        <input id="op-tp" inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="kosong = tanpa TP" />
      </div>
      <div className="fld">
        <label htmlFor="op-risk">Risiko %</label>
        <div className="row-inline">
          <input id="op-risk" inputMode="decimal" value={riskPct} onChange={(e) => setRiskPct(e.target.value)} />
          <button className="btn btn--secondary btn--sm" onClick={lotFromRisk} disabled={!spec}>Lot dari %</button>
        </div>
      </div>
      <div className="op-info">
        <span>Risiko: {risk ? `${money(risk.risk_money)} ${risk.currency} (${risk.risk_pct}%)` : '—'}</span>
        <span>Margin: {risk?.margin != null ? money(risk.margin) : '—'}</span>
        {spec && <span>Step {spec.volume_step.toFixed(decimalsOf(spec.volume_step))} · maks {settings?.max_lot ?? '—'}</span>}
      </div>
      {isDemo && settings && (
        <label className="op-check">
          <input type="checkbox" checked={settings.one_click} onChange={(e) => onSettings({ one_click: e.target.checked })} />
          One-click trading (tanpa konfirmasi, hanya demo)
        </label>
      )}
      {blocking && <p className="warn small">Ada perintah {blocking.status} untuk {label}; tunggu atau konfirmasi di tab Jurnal.</p>}
      {error && <p className="error small" role="alert">{error}</p>}
      {last && (
        <p className="small muted" aria-live="polite">
          {last.text}: <b>{STATUS_TEXT[lastCmd?.status ?? 'QUEUED']}</b>
          {lastCmd?.retcode_text && lastCmd.status === 'REJECTED' ? ` (${lastCmd.retcode_text})` : ''}
        </p>
      )}
      {confirm && (
        <ConfirmDialog title={isReal ? 'Konfirmasi order — AKUN REAL' : 'Konfirmasi order'} rows={confirmRows} busy={busy} error={error}
                       tone={confirm.draft.side} confirmLabel={`Kirim ${confirm.draft.side.toUpperCase()}`}
                       onConfirm={() => send(confirm)} onClose={() => setConfirm(null)} />
      )}
    </section>
  )
}
