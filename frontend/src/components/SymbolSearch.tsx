import { useMemo, useState } from 'react'
import type { SymbolRow } from '../api'
import { Modal } from './Modal'

export function SymbolSearch({ rows, onPick, onClose }: { rows: SymbolRow[]; onPick: (name: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const Q = q.trim().toUpperCase()
    return rows
      .filter((r) => !Q || r.name.toUpperCase().includes(Q) || (r.canonical ?? '').includes(Q) || r.description.toUpperCase().includes(Q))
      .slice(0, 200)
  }, [rows, q])
  return (
    <Modal title="Cari simbol" onClose={onClose}>
      <input className="search" autoFocus placeholder="Ketik simbol, mis. XAU, EUR, BTC…" value={q} onChange={(e) => setQ(e.target.value)}
             onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) { onPick(list[0].name); onClose() } }} />
      <div className="list">
        {list.map((r) => (
          <button key={r.name} className="list-row" onClick={() => { onPick(r.name); onClose() }}>
            <b>{r.name}</b>
            {r.canonical && r.canonical !== r.name && <span className="tag">{r.canonical}</span>}
            <span className="muted">{r.description}</span>
            <span className="tag">{r.path.split('\\')[0]}</span>
          </button>
        ))}
        {list.length === 0 && <div className="muted pad">Tidak ditemukan</div>}
      </div>
    </Modal>
  )
}
