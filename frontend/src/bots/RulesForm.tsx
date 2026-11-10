// Form bot indicator_rules (T8C-1): buat + ubah, 0–2 kondisi per sisi, SL/TP, keluar saat berlawanan, pratinjau 20 bar.
import { useState } from 'react'
import { api, type BotPreview } from '../api'
import { buildParams, type CondDraft, emptyRules, type ExitDraft, MAX_CONDS, newDraft, type RulesDraft, rulesFromParams } from './botRules'
import { ConditionEditor } from './ConditionEditor'
import { Button } from '../components/Button'

const fmtT = (t: number) => new Date(t).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
const px = (v: number | null) => (v === null ? '—' : String(Math.round(v * 1e5) / 1e5))

export function previewLabel(i: { action: string; side: string; sl: number | null; tp: number | null }): string {
  if (i.action === 'close') return `Tutup ${i.side === 'buy' ? 'beli' : 'jual'}`
  return `${i.side === 'buy' ? 'Beli' : 'Jual'} · SL ${px(i.sl)} · TP ${px(i.tp)}`
}

function ExitEditor({ label, d, optional, onChange }: { label: string; d: ExitDraft; optional?: boolean; onChange: (d: ExitDraft) => void }) {
  return (
    <div className="exit-editor">
      <label>{label}
        <select value={d.kind} aria-label={`Jenis ${label}`} onChange={(e) => onChange({ ...d, kind: e.target.value as ExitDraft['kind'] })}>
          <option value="atr">ATR</option><option value="price">Jarak harga</option>{optional && <option value="none">Tanpa {label}</option>}
        </select>
      </label>
      {d.kind === 'atr' && (<>
        <label>Periode ATR<input inputMode="numeric" aria-label={`Periode ATR ${label}`} value={d.period} onChange={(e) => onChange({ ...d, period: e.target.value })} /></label>
        <label>Kali ATR<input inputMode="decimal" aria-label={`Kali ATR ${label}`} value={d.mult} onChange={(e) => onChange({ ...d, mult: e.target.value })} /></label>
      </>)}
      {d.kind === 'price' && (
        <label>Jarak harga<input inputMode="decimal" aria-label={`Jarak harga ${label}`} value={d.dist} onChange={(e) => onChange({ ...d, dist: e.target.value })} /></label>
      )}
    </div>
  )
}

function Side({ title, list, onChange }: { title: string; list: CondDraft[]; onChange: (l: CondDraft[]) => void }) {
  return (
    <fieldset className="rules-side"><legend>{title}</legend>
      <div className="small muted">{list.length === 0 ? 'Tanpa kondisi: sisi ini tidak dipakai.' : 'Semua kondisi harus benar (DAN).'}</div>
      {list.map((d, i) => (
        <ConditionEditor key={i} draft={d} label={`${title} kondisi ${i + 1}`}
                         onChange={(nd) => onChange(list.map((x, j) => (j === i ? nd : x)))} onRemove={() => onChange(list.filter((_, j) => j !== i))} />
      ))}
      <Button variant="secondary" size="sm" type="button" disabled={list.length >= MAX_CONDS} onClick={() => onChange([...list, newDraft()])}>Tambah kondisi {title}</Button>
    </fieldset>
  )
}

export function RulesForm({ accountId, symbol, tf, strategy = 'indicator_rules', initial, submitLabel, onSubmit }: {
  accountId: string; symbol: string; tf: string; strategy?: string
  initial?: Record<string, unknown>; submitLabel: string
  onSubmit: (params: Record<string, unknown>) => Promise<void>
}) {
  const [r, setR] = useState<RulesDraft>(() => (initial ? rulesFromParams(initial) : emptyRules()))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [prev, setPrev] = useState<BotPreview | null>(null)

  const preview = async () => {
    const b = buildParams(r)
    if (b.error || !b.params) { setErr(b.error ?? ''); return }
    setErr(''); setBusy(true)
    try { setPrev(await api.bots.preview({ strategy, account_id: accountId, symbol, tf, params: b.params })) }
    catch (e) { setPrev(null); setErr((e as Error).message) }
    finally { setBusy(false) }
  }
  const save = async () => {
    const b = buildParams(r)
    if (b.error || !b.params) { setErr(b.error ?? ''); return }
    setErr(''); setBusy(true)
    try { await onSubmit(b.params) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="rules-form">
      <Side title="Beli" list={r.buy} onChange={(buy) => { setR({ ...r, buy }); setPrev(null) }} />
      <Side title="Jual" list={r.sell} onChange={(sell) => { setR({ ...r, sell }); setPrev(null) }} />
      <ExitEditor label="SL" d={r.sl} onChange={(sl) => setR({ ...r, sl })} />
      <ExitEditor label="TP" d={r.tp} optional onChange={(tp) => setR({ ...r, tp })} />
      <label className="check"><input type="checkbox" checked={r.exitOpposite} onChange={(e) => setR({ ...r, exitOpposite: e.target.checked })} />
        Tutup posisi saat sinyal berlawanan</label>
      <div className="small muted">Ukuran order mengikuti "Risiko/order %" di Batas. Disarankan klik Pratinjau dulu sebelum menyimpan.</div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row-actions">
        <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={preview}>Pratinjau</Button>
        <Button variant="primary" size="sm" type="button" disabled={busy} onClick={save}>{submitLabel}</Button>
      </div>
      {prev && (
        <div className="rules-preview" aria-label="Hasil pratinjau">
          {!prev.warmup_ok && <p className="warn-t" role="status">Data pemanasan kurang (butuh ≥ {prev.min_bars} bar, tersedia {prev.bars}); sinyal awal bisa kosong.</p>}
          <table><tbody>
            {prev.entries.map((e) => (
              <tr key={e.t}>
                <td>{fmtT(e.t)}</td>
                <td>{e.intents.length ? e.intents.map(previewLabel).join(', ') : '—'}{e.conflict && <span className="warn-t"> ⚠ sinyal bertentangan</span>}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
    </div>
  )
}

