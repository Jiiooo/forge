// Pemilih indikator MT5 bersama (form alert T8B-1 dan editor kondisi bot T8C-1): select bergrup + input indikator.
import { InputField } from '../components/IndicatorDialog'
import { GROUP_LABEL, SPECS } from '../indicators/mt5/specs'
import type { IndicatorSpec, Inputs, InputValue } from '../indicators/mt5/types'

const GROUPS: IndicatorSpec['group'][] = ['trend', 'oscillator', 'volume', 'billwilliams']

export function Mt5Picker({ type, spec, inputs, ariaLabel, onType, onInput }: {
  type: string; spec: IndicatorSpec; inputs: Inputs; ariaLabel: string
  onType: (t: string) => void; onInput: (key: string, v: InputValue) => void
}) {
  return (
    <>
      <label>Indikator
        <select value={type} aria-label={ariaLabel} onChange={(e) => onType(e.target.value)}>
          {GROUPS.map((g) => (
            <optgroup key={g} label={GROUP_LABEL[g]}>
              {SPECS.filter((s) => s.group === g).map((s) => <option key={s.type} value={s.type}>{s.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {spec.inputs.map((d) => (
        <label key={d.key} className="ind-field"><span>{d.label}</span>
          <InputField def={d} value={inputs[d.key]} onChange={(v) => onInput(d.key, v)} />
        </label>
      ))}
    </>
  )
}
