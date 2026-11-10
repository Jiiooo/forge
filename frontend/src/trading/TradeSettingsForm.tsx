import { useEffect, useState } from 'react'
import { api, type TradeSettings } from '../api'
import { Button } from '../components/Button'

/** Setelan trading akun: batas lot dan deviation (point). Aturan sama dengan server (PUT /trade-settings). */
export function TradeSettingsForm({ accountId }: { accountId: string }) {
  const [maxLot, setMaxLot] = useState('')
  const [deviation, setDeviation] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const apply = (s: TradeSettings) => { setMaxLot(String(s.max_lot)); setDeviation(String(s.deviation)); setLoaded(true) }

  useEffect(() => {
    setLoaded(false); setMsg(null)
    let alive = true
    api.tradeSettings(accountId).then((s) => { if (alive) apply(s) }, (e) => { if (alive) setMsg({ ok: false, text: String(e.message ?? e) }) })
    return () => { alive = false }
  }, [accountId])

  const lot = Number(maxLot)
  const dev = Number(deviation)
  const lotOk = maxLot.trim() !== '' && Number.isFinite(lot) && lot > 0 && lot <= 100
  const devOk = deviation.trim() !== '' && Number.isInteger(dev) && dev >= 0 && dev <= 1000

  const save = async () => {
    setBusy(true); setMsg(null)
    try {
      apply(await api.putTradeSettings(accountId, { max_lot: lot, deviation: dev }))
      setMsg({ ok: true, text: 'Tersimpan' })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally { setBusy(false) }
  }

  return (
    <form className="trade-settings" onSubmit={(e) => { e.preventDefault(); void save() }} style={{ padding: '8px 10px', display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
      <strong style={{ flexBasis: '100%' }}>Setelan trading akun</strong>
      <label>Batas lot (0–100)<br /><input aria-label="Batas lot" inputMode="decimal" value={maxLot} onChange={(e) => setMaxLot(e.target.value)} disabled={!loaded} /></label>
      <label>Deviation (point, 0–1000)<br /><input aria-label="Deviation" inputMode="numeric" value={deviation} onChange={(e) => setDeviation(e.target.value)} disabled={!loaded} /></label>
      <Button variant="secondary" size="sm" type="submit" disabled={!loaded || busy || !lotOk || !devOk}>Simpan</Button>
      {msg && <span role="status" style={{ color: msg.ok ? 'var(--up)' : 'var(--down)' }}>{msg.text}</span>}
    </form>
  )
}
