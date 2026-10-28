import { useEffect, useMemo, useState } from 'react'
import { api, live, newClientId, sendCommand, type CalcResult, type Command, type Quote, type SymbolSpec, type TradeSettings } from '../api'
import { ConfirmDialog } from '../trading/ConfirmDialog'
import { blockingCommand } from '../trading/useTrading'
import { fmt, money, parseNum, validateDraft, type Draft } from '../trading/validate'
import { isRealMode, tradeUnlocked } from '../trading/realKeys'
import { positionStats } from './geometry/projection'
import { draftFromPosition, sideOf } from './positionDraft'
import type { Drawing } from './store'

interface Props {
  drawing: Drawing                 // gambar long/short terpilih
  accountId: string
  symbol: string
  label: string
  tradeMode: string | null
  realKeys?: import('../api').RealKeys | null
  ready: boolean
  commands: Command[]
  settings: TradeSettings | null
  setExtra: (id: string, text: string) => void
}

/** Bagian properti Long/Short: lot dari % risiko, lalu "Kirim order" (selalu lewat konfirmasi, rencana §5). */
export function PositionOrder({ drawing: d, accountId, symbol, label, tradeMode, realKeys, ready, commands, settings, setExtra }: Props) {
  const [spec, setSpec] = useState<SymbolSpec | null>(null)
  const [quote, setQuote] = useState<{ bid: number; ask: number } | null>(null)
  const [riskPct, setRiskPct] = useState('1')
  const [calc, setCalc] = useState<CalcResult | null>(null)
  const [confirm, setConfirm] = useState<{ draft: Draft; cid: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')

  useEffect(() => {
    if (!accountId || !symbol || !ready) return
    api.symbolInfo(accountId, symbol).then((s) => { setSpec(s); setQuote((q) => q ?? { bid: s.bid, ask: s.ask }) },
                                          (e: Error) => setError(e.message))
    return live.subscribeQuotes(accountId, symbol, (q: Quote) => setQuote({ bid: q.bid, ask: q.ask }))
  }, [accountId, symbol, ready])

  const side = sideOf(d.tool)
  const [entry, stop, target] = [d.points[0]?.p, d.points[1]?.p, d.points[2]?.p]
  const stats = entry != null && stop != null && target != null ? positionStats(side, entry, stop, target) : null
  const pct = parseNum(riskPct)
  const canCalc = !!spec && !!stats?.valid && !!pct && pct > 0

  // lot dari % risiko di akun ini (order_calc_profit), dihitung ulang saat gambar atau % berubah
  useEffect(() => {
    if (!canCalc || !stats) return
    let alive = true
    const t = window.setTimeout(() => {
      api.calc({ account_id: accountId, symbol, side, price: stats.entry, sl: stats.stop, risk_pct: pct })
        .then((r) => { if (alive) setCalc(r) }, (e: Error) => { if (alive) setError(e.message) })
    }, 300)
    return () => { alive = false; window.clearTimeout(t) }
  }, [accountId, symbol, canCalc, side, stats?.entry, stats?.stop, pct])  // eslint-disable-line react-hooks/exhaustive-deps

  const shown = canCalc ? calc : null
  const extra = shown && !shown.note ? `Risiko ${money(shown.risk_money)} ${shown.currency} (${shown.risk_pct}%) · Lot ${shown.volume}` : ''
  useEffect(() => { setExtra(d.id, extra) }, [d.id, extra, setExtra])
  useEffect(() => () => setExtra(d.id, ''), [d.id, setExtra])

  const isDemo = tradeMode === 'demo'
  const unlocked = tradeUnlocked(tradeMode, realKeys)
  const blocking = blockingCommand(commands, symbol)
  const disabled = !ready || !spec || !quote || !shown || !!shown.note || busy || !!blocking || !unlocked

  const open = () => {
    setError(''); setSent('')
    if (!spec || !quote || !shown) return
    const { draft, error: e } = draftFromPosition(d, shown.volume, quote.bid, quote.ask, spec.digits)
    if (!draft) { setError(e); return }
    const err = validateDraft(draft, spec, quote.bid, quote.ask, settings?.max_lot ?? Infinity)
    if (err) { setError(err); return }
    setConfirm({ draft, cid: newClientId() })   // selalu konfirmasi, walau one-click aktif
  }

  const send = async ({ draft, cid }: { draft: Draft; cid: string }) => {
    setBusy(true); setError('')
    const request: Record<string, unknown> = { symbol, side: draft.side, type: draft.type, volume: draft.volume, sl: draft.sl, tp: draft.tp }
    if (draft.price) request.price = draft.price
    try {
      const c = await sendCommand(cid, accountId, 'open', request)
      setConfirm(null)
      if (c.status === 'REJECTED') setError(c.retcode_text ?? 'Ditolak')
      else setSent(`${draft.side.toUpperCase()} ${draft.type} ${draft.volume} ${label} terkirim`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const digits = spec?.digits ?? 5
  const rows = useMemo(() => {
    if (!confirm) return []
    const dr = confirm.draft
    return [
      { label: 'Akun', value: <><span className={`badge ${isDemo ? 'demo' : 'real'}`}>{isDemo ? 'DEMO' : isRealMode(tradeMode) ? 'AKUN REAL' : (tradeMode ?? '?').toUpperCase()}</span> {accountId}</> },
      { label: 'Simbol', value: label },
      { label: 'Arah', value: <span className={`side-b ${dr.side}`}>{dr.side.toUpperCase()} {dr.type}</span> },
      { label: 'Lot', value: dr.volume },
      { label: 'Harga', value: dr.type === 'market' ? `market (${fmt(dr.side === 'buy' ? quote?.ask : quote?.bid, digits)})` : fmt(dr.price, digits) },
      { label: 'SL / TP', value: `${fmt(dr.sl, digits)} / ${fmt(dr.tp, digits)}` },
      { label: 'Risiko', value: shown ? `${money(shown.risk_money)} ${shown.currency} (${shown.risk_pct}%)` : '…' },
      { label: 'R:R', value: stats?.rr != null ? stats.rr.toFixed(2) : '—' },
    ]
  }, [confirm, shown, quote, digits, label, accountId, isDemo, tradeMode, stats?.rr])

  const status = shown?.note ? shown.note : shown ? `Lot ${shown.volume}` : stats && !stats.valid ? 'Sisi salah' : '…'
  return (
    <span className="pos-order">
      <label className="small muted" htmlFor="po-risk">Risiko %</label>
      <input id="po-risk" className="po-risk" inputMode="decimal" value={riskPct} onChange={(e) => setRiskPct(e.target.value)} />
      <span className="small">{status}</span>
      <button className={`primary tone-${side}`} disabled={disabled} onClick={open}
              title={!unlocked ? 'Order diblokir: kunci trading real belum lengkap' : blocking ? `Ada perintah ${blocking.status}` : 'Kirim order dari gambar'}>
        Kirim order
      </button>
      {error && <span className="error small" role="alert">{error}</span>}
      {sent && <span className="small" aria-live="polite">{sent}</span>}
      {confirm && (
        <ConfirmDialog title={isRealMode(tradeMode) ? 'Konfirmasi order dari gambar — AKUN REAL' : 'Konfirmasi order dari gambar'} rows={rows} busy={busy} error={error} tone={confirm.draft.side}
                       confirmLabel={`Kirim ${confirm.draft.side.toUpperCase()}`} onConfirm={() => send(confirm)} onClose={() => setConfirm(null)} />
      )}
    </span>
  )
}
