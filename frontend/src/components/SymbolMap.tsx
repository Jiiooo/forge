import { useEffect, useState } from 'react'
import { api, type MapRow } from '../api'
import { Modal } from './Modal'
import { Button } from './Button'

export function SymbolMap({ accountId, label, onClose, onSaved }: {
  accountId: string; label: string; onClose: () => void; onSaved: () => void
}) {
  const [rows, setRows] = useState<MapRow[] | null>(null)
  const [ambiguous, setAmbiguous] = useState<string[]>([])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.symbolMap(accountId).then((r) => { setRows(r.rows); setAmbiguous(r.ambiguous) }, (e: Error) => setError(e.message))
  }, [accountId])

  async function save(list: { broker_symbol: string; canonical: string }[]) {
    if (!list.length) return
    try {
      const r = await api.putSymbolMap(accountId, list)
      setRows(r.rows)
      setEdits({})
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const proposed = rows?.filter((r) => r.status === 'proposed') ?? []
  const shown = (rows ?? []).filter((r) => !filter || r.broker_symbol.includes(filter.toUpperCase()) || r.canonical.includes(filter.toUpperCase()))

  return (
    <Modal title={`Pengaturan → Simbol · ${label}`} onClose={onClose} resizable>
      <p className="muted small">
        Nama kanonik memasangkan simbol yang sama di broker berbeda (mis. XAUUSDm dan XAUUSD.raw → XAUUSD).
        Angka untuk hitungan order tidak pernah diambil dari peta ini.
      </p>
      {error && <div className="error">{error}</div>}
      {ambiguous.length > 0 && (
        <div className="warn small">Ambigu (tidak diusulkan, atur manual bila perlu): {ambiguous.join(', ')}</div>
      )}
      <div className="map-actions">
        <input className="search" placeholder="Saring…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Button variant="primary" size="sm" disabled={!proposed.length}
                onClick={() => save(proposed.map((r) => ({ broker_symbol: r.broker_symbol, canonical: r.canonical })))}>
          Konfirmasi semua usulan ({proposed.length})
        </Button>
      </div>
      {!rows ? <div className="muted pad">Memuat…</div> : (
        <table className="map">
          <thead><tr><th>Simbol broker</th><th>Kanonik</th><th>Status</th><th /></tr></thead>
          <tbody>
            {shown.slice(0, 300).map((r) => (
              <tr key={r.broker_symbol}>
                <td>{r.broker_symbol}</td>
                <td><input value={edits[r.broker_symbol] ?? r.canonical} aria-label={`Kanonik ${r.broker_symbol}`}
                           onChange={(e) => setEdits({ ...edits, [r.broker_symbol]: e.target.value.toUpperCase() })} /></td>
                <td><span className={`tag ${r.status}`}>{r.status === 'confirmed' ? 'terkonfirmasi' : 'usulan'}</span></td>
                <td><Button variant="secondary" size="sm" onClick={() => save([{ broker_symbol: r.broker_symbol, canonical: edits[r.broker_symbol] ?? r.canonical }])}>
                  Konfirmasi</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  )
}
