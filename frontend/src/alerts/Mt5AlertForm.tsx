// Form alert indikator MT5 (T8B-1): tipe + input (terkunci bila dari instance di chart), buffer, 4 kondisi, arah, pesan.
import { useMemo, useState } from 'react'
import { api, ApiError, type AlertCond, type Mt5AlertOp, type Mt5AlertRef, type Tf } from '../api'
import { InputField, summary } from '../components/IndicatorDialog'
import { defaultInputs, GROUP_LABEL, normalizeInputs, specOf, SPECS } from '../indicators/mt5/specs'
import type { IndicatorInstance, IndicatorSpec, Inputs, InputValue } from '../indicators/mt5/types'
import { ALERT_TFS, colorName, MAX_MESSAGE, mt5BufferText } from './alertLines'

/** Sama dengan ABSOLUTE_LEVEL_TYPES / ABSOLUTE_MSG di backend/tradedesk/alerts.py (R6). */
const ABSOLUTE_TYPES = ['MT5_AD', 'MT5_OBV']
export const ABSOLUTE_MSG = 'Level AD/OBV bergantung bar pertama; gunakan perpotongan atau perubahan arah'

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`)
const GROUPS: IndicatorSpec['group'][] = ['trend', 'oscillator', 'volume', 'billwilliams']
const OPS: Mt5AlertOp[] = ['cross_value', 'cross_buffer', 'color_change', 'direction_change']
const OP_LABEL: Record<Mt5AlertOp, string> = {
  cross_value: 'Melewati nilai', cross_buffer: 'Memotong garis lain', color_change: 'Berubah warna', direction_change: 'Berubah arah',
}
const DIR_LABEL: Record<Mt5AlertOp, Record<AlertCond, string>> = {
  cross_value: { cross: 'Melewati (dua arah)', up: 'Melewati ke atas', down: 'Melewati ke bawah' },
  cross_buffer: { cross: 'Memotong (dua arah)', up: 'Memotong ke atas', down: 'Memotong ke bawah' },
  color_change: { cross: '', up: '', down: '' },
  direction_change: { cross: 'Berbalik arah (naik atau turun)', up: 'Berbalik naik', down: 'Berbalik turun' },
}

const valueBuffers = (spec: IndicatorSpec) => spec.buffers.filter((b) => b.style !== 'none')
const colorBuffers = (spec: IndicatorSpec) => spec.buffers.filter((b) => b.colorFrom)
const sameInputs = (a: Inputs, b: Inputs) => Object.keys(a).every((k) => a[k] === b[k])

interface OtherOpt { value: string; label: string; other: NonNullable<Mt5AlertRef['other']> }

/** Pembanding `cross_buffer`: buffer lain di indikator ini + buffer instance MT5 lain di chart (R6: AD/OBV hanya yang sama). */
export function otherOptions(type: string, inputs: Inputs, buffer: string, instances: IndicatorInstance[]): OtherOpt[] {
  const spec = specOf(type)
  if (!spec) return []
  const out: OtherOpt[] = valueBuffers(spec).filter((b) => b.key !== buffer)
    .map((b) => ({ value: `self:${b.key}`, label: `${b.label} (indikator ini)`, other: { buffer: b.key } }))
  for (const inst of instances) {
    const os = specOf(inst.type)
    if (!os) continue
    const oin = normalizeInputs(os, inst.inputs)
    if (inst.type === type && sameInputs(oin, inputs)) continue         // instance ini sendiri: sudah di atas
    if (ABSOLUTE_TYPES.includes(type) || ABSOLUTE_TYPES.includes(inst.type)) continue
    for (const b of valueBuffers(os)) {
      out.push({ value: `inst:${inst.id}:${b.key}`, label: mt5BufferText(inst.type, oin, b.key), other: { type: inst.type, inputs: oin, buffer: b.key } })
    }
  }
  return out
}

export interface Mt5Draft {
  type: string; inputs: Inputs; tf: string; buffer: string; op: Mt5AlertOp
  value: string; otherKey: string; color: number
}

/** Ref dari isian, atau galat untuk ditampilkan. */
export function buildMt5Ref(d: Mt5Draft, instances: IndicatorInstance[]): { ref?: Mt5AlertRef; error: string | null } {
  const spec = specOf(d.type)
  if (!spec) return { error: 'Pilih indikator' }
  const inputs = normalizeInputs(spec, d.inputs)
  const base = { type: d.type, inputs, tf: d.tf as Tf, buffer: d.buffer, op: d.op }
  if (d.op === 'cross_value') {
    if (ABSOLUTE_TYPES.includes(d.type)) return { error: ABSOLUTE_MSG }
    const v = Number(d.value.trim().replace(',', '.'))
    if (!d.value.trim() || !Number.isFinite(v)) return { error: 'Nilai harus angka' }
    return { ref: { ...base, value: v }, error: null }
  }
  if (d.op === 'cross_buffer') {
    const o = otherOptions(d.type, inputs, d.buffer, instances).find((x) => x.value === d.otherKey)
    return o ? { ref: { ...base, other: o.other }, error: null } : { error: 'Pilih garis pembanding' }
  }
  if (d.op === 'color_change') return { ref: { ...base, color: d.color }, error: null }
  return { ref: base, error: null }
}

export function Mt5AlertForm({ accountId, symbol, chartTf, instance, instances, onClose, onCreated }: {
  accountId: string; symbol: string; chartTf: string
  /** terisi = jalan dari chart: tipe dan input terkunci */
  instance?: IndicatorInstance
  /** instance MT5 yang aktif di chart (untuk pembanding lintas indikator) */
  instances: IndicatorInstance[]
  onClose: () => void; onCreated: () => void
}) {
  const locked = !!instance
  const init = (instance && specOf(instance.type)) || SPECS.find((s) => s.type === 'MT5_RSI') || SPECS[0]
  const [type, setType] = useState(init.type)
  const [inputs, setInputs] = useState<Inputs>(instance ? normalizeInputs(init, instance.inputs) : defaultInputs(init))
  const [tf, setTf] = useState<string>((ALERT_TFS as readonly string[]).includes(chartTf) ? chartTf : 'H1')
  const [buffer, setBuffer] = useState(valueBuffers(init)[0].key)
  const [op, setOp] = useState<Mt5AlertOp>('cross_value')
  const [cond, setCond] = useState<AlertCond>('cross')
  const [value, setValue] = useState(String(init.levels?.[0] ?? ''))
  const [otherKey, setOtherKey] = useState('')
  const [color, setColor] = useState(0)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [id] = useState(uuid)          // satu id per form: POST diulang tidak membuat alert ganda

  const spec = specOf(type) ?? init
  const vbufs = valueBuffers(spec)
  const cbufs = colorBuffers(spec)
  const normInputs = useMemo(() => normalizeInputs(spec, inputs), [spec, inputs])
  const others = useMemo(() => otherOptions(type, normInputs, buffer, instances), [type, normInputs, buffer, instances])
  const absolute = ABSOLUTE_TYPES.includes(type)
  const avail: Record<Mt5AlertOp, boolean> = {
    cross_value: !absolute, cross_buffer: others.length > 0, color_change: cbufs.length > 0, direction_change: true,
  }
  const effOp: Mt5AlertOp = avail[op] ? op : (OPS.find((o) => avail[o]) ?? 'direction_change')
  const effOther = others.some((o) => o.value === otherKey) ? otherKey : (others[0]?.value ?? '')
  // color_change memilih buffer berwarna (mis. UPPER pada Fractals); op lain memilih buffer nilai
  const pool = effOp === 'color_change' ? cbufs : vbufs
  const effBuffer = pool.some((b) => b.key === buffer) ? buffer : pool[0].key
  const colorDef = cbufs.find((b) => b.key === effBuffer)
  const nColors = colorDef?.palette?.length ?? 2
  const effCond: AlertCond = effOp === 'color_change' ? 'cross' : cond

  const pickType = (t: string) => {
    const s = specOf(t)
    if (!s) return
    setType(t); setInputs(defaultInputs(s)); setBuffer(valueBuffers(s)[0].key); setValue(String(s.levels?.[0] ?? ''))
    setOtherKey(''); setColor(0)
  }

  const submit = async () => {
    if (message.length > MAX_MESSAGE) { setError(`Pesan maksimal ${MAX_MESSAGE} karakter`); return }
    const r = buildMt5Ref({ type, inputs, tf, buffer: effBuffer, op: effOp, value, otherKey: effOther, color }, instances)
    if (r.error || !r.ref) { setError(r.error ?? ''); return }
    setBusy(true)
    setError('')
    try {
      await api.alerts.create({ id, account_id: accountId, symbol, cond: effCond, message, kind: 'indicator', ref: r.ref as unknown as Record<string, unknown> })
      onCreated()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 503) setError('Menunggu harga dari akun ini — tunggu quote masuk, lalu coba lagi.')
      else setError((e as Error).message)   // 422 dari server ditampilkan apa adanya
    } finally {
      setBusy(false)
    }
  }

  const setInput = (key: string, v: InputValue) => setInputs((p) => normalizeInputs(spec, { ...p, [key]: v }))
  const fakeInst = { inputs: normInputs } as IndicatorInstance
  return (
    <form className="alert-form mt5-alert-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      {locked
        ? <p className="mt5-locked" aria-label="Indikator alert"><b>{spec.label}</b>{spec.inputs.length > 0 && <span className="muted"> ({summary(fakeInst, spec)})</span>}</p>
        : (
          <>
            <label>Indikator
              <select value={type} aria-label="Indikator alert" onChange={(e) => pickType(e.target.value)}>
                {GROUPS.map((g) => (
                  <optgroup key={g} label={GROUP_LABEL[g]}>
                    {SPECS.filter((s) => s.group === g).map((s) => <option key={s.type} value={s.type}>{s.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            {spec.inputs.map((d) => (
              <label key={d.key} className="ind-field"><span>{d.label}</span>
                <InputField def={d} value={inputs[d.key]} onChange={(v) => setInput(d.key, v)} />
              </label>
            ))}
          </>
        )}
      <label>Timeframe
        <select value={tf} aria-label="Timeframe indikator" onChange={(e) => setTf(e.target.value)}>
          {ALERT_TFS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label>Kondisi
        <select value={effOp} aria-label="Jenis kondisi" onChange={(e) => setOp(e.target.value as Mt5AlertOp)}>
          {OPS.map((o) => <option key={o} value={o} disabled={!avail[o]}>{OP_LABEL[o]}</option>)}
        </select>
      </label>
      {absolute && <span className="muted small" role="note">Melewati nilai nonaktif: {ABSOLUTE_MSG}.</span>}
      {pool.length > 1 && (
        <label>Buffer
          <select value={effBuffer} aria-label="Buffer" onChange={(e) => setBuffer(e.target.value)}>
            {pool.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </select>
        </label>
      )}
      {effOp === 'cross_value' && (
        <label>Nilai
          <input value={value} inputMode="decimal" aria-label="Nilai alert" onChange={(e) => setValue(e.target.value)} />
        </label>
      )}
      {effOp === 'cross_buffer' && (
        <label>Garis pembanding
          <select value={effOther} aria-label="Garis pembanding" onChange={(e) => setOtherKey(e.target.value)}>
            {others.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      {effOp === 'color_change' && (
        <fieldset className="mt5-colors"><legend>Berubah ke warna</legend>
          {Array.from({ length: nColors }, (_, i) => (
            <label key={i} className="mt5-color">
              <input type="radio" name="mt5-color" aria-label={colorName(i)} checked={color === i} onChange={() => setColor(i)} />
              <span className="swatch" style={{ background: colorDef?.palette?.[i] ?? 'var(--muted)' }} />{colorName(i)}
            </label>
          ))}
        </fieldset>
      )}
      {effOp !== 'color_change' && (
        <label>Arah
          <select value={cond} aria-label="Arah" onChange={(e) => setCond(e.target.value as AlertCond)}>
            {(['cross', 'up', 'down'] as AlertCond[]).map((c) => <option key={c} value={c}>{DIR_LABEL[effOp][c]}</option>)}
          </select>
        </label>
      )}
      <label>Pesan (opsional)
        <input value={message} maxLength={MAX_MESSAGE + 50} aria-label="Pesan alert" onChange={(e) => setMessage(e.target.value)} />
      </label>
      <span className="muted small">{message.length}/{MAX_MESSAGE} · Dihitung server saat bar {tf} tutup, dari 2000 bar</span>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="alert-actions">
        <button type="button" className="ghost" onClick={onClose}>Batal</button>
        <button type="submit" className="primary" disabled={busy}>Buat alert</button>
      </div>
    </form>
  )
}
