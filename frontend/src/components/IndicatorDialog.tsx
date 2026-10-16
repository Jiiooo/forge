import { INDICATORS, type IndicatorPref } from '../store'
import { Modal } from './Modal'

function parseParams(text: string): number[] | null {
  const xs = text.split(',').map((s) => Number(s.trim()))
  return xs.length && xs.every((x) => Number.isFinite(x) && x > 0) ? xs : null
}

export function IndicatorDialog({ value, onChange, onClose }: {
  value: IndicatorPref[]; onChange: (v: IndicatorPref[]) => void; onClose: () => void
}) {
  const active = new Map(value.map((v) => [v.name, v]))
  const toggle = (name: string, params: number[]) =>
    onChange(active.has(name) ? value.filter((v) => v.name !== name) : [...value, { name, params }])
  const setParams = (name: string, text: string) => {
    const params = parseParams(text)
    if (params) onChange(value.map((v) => (v.name === name ? { ...v, params } : v)))
  }
  return (
    <Modal title="Indikator" onClose={onClose}>
      {INDICATORS.map((d) => {
        const cur = active.get(d.name)
        return (
          <div key={d.name} className="ind-row">
            <label><input type="checkbox" checked={!!cur} onChange={() => toggle(d.name, d.params)} /> <b>{d.label}</b>
              <span className="muted"> {d.main ? 'di chart' : 'panel bawah'}</span></label>
            {cur && (
              <input className="params" defaultValue={cur.params.join(', ')} aria-label={`Parameter ${d.label}`}
                     onBlur={(e) => setParams(d.name, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setParams(d.name, e.currentTarget.value)} />
            )}
          </div>
        )
      })}
      <p className="muted small">Parameter dipisah koma, mis. periode MA "5, 10, 30, 60".</p>
    </Modal>
  )
}
