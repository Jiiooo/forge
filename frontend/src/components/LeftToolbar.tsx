import { useState } from 'react'
import { SPIKE_TOOLS, drawOnActive } from '../drawing/overlays'

// Toolbar alat gambar ala TradingView. Spike 3a: hanya alat spike yang aktif;
// grup lain tetap nonaktif sampai batch 3b (toolbar lengkap dengan flyout).
const GROUPS = [
  ['✛', 'Kursor'], ['╱', 'Garis, channel, pitchfork'], ['≡', 'Fibonacci & Gann'], ['⋈', 'Pola'],
  ['⊟', 'Prediksi & ukur (Long/Short)'], ['✎', 'Bentuk & kuas'], ['T', 'Teks & anotasi'], ['☺', 'Ikon'],
  ['📏', 'Ukur'], ['🔍', 'Zoom'], ['🧲', 'Magnet'], ['🔒', 'Kunci'], ['👁', 'Sembunyikan'], ['🗑', 'Hapus'],
]
const SPIKE_ICON: Record<string, string> = { pitchfork: '⑂', fibret: 'F', long: '▲', short: '▼', path: '⌇', brush: '🖌' }

export function LeftToolbar() {
  const [active, setActive] = useState('')
  return (
    <nav className="toolbar" aria-label="Alat gambar">
      {SPIKE_TOOLS.map((t) => (
        <button key={t.id} className={`tool spike ${active === t.id ? 'on' : ''}`} title={`${t.name} (spike 3a)`}
                aria-label={t.name}
                onClick={() => { if (drawOnActive(t.id)) setActive(t.id) }}>
          {SPIKE_ICON[t.id]}
        </button>
      ))}
      <span className="tool-sep" />
      {GROUPS.map(([icon, name]) => (
        <button key={name} className="tool" disabled title={`${name} — batch 3b`}>{icon}</button>
      ))}
    </nav>
  )
}
