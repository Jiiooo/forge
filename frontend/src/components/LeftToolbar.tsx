// Toolbar alat gambar ala TradingView: tampil sesuai mockup, tetapi nonaktif sampai Tahap 3.
const GROUPS = [
  ['✛', 'Kursor'], ['╱', 'Garis, channel, pitchfork'], ['≡', 'Fibonacci & Gann'], ['⋈', 'Pola'],
  ['⊟', 'Prediksi & ukur (Long/Short)'], ['✎', 'Bentuk & kuas'], ['T', 'Teks & anotasi'], ['☺', 'Ikon'],
  ['📏', 'Ukur'], ['🔍', 'Zoom'], ['🧲', 'Magnet'], ['🔒', 'Kunci'], ['👁', 'Sembunyikan'], ['🗑', 'Hapus'],
]

export function LeftToolbar() {
  return (
    <nav className="toolbar" aria-label="Alat gambar (Tahap 3)">
      {GROUPS.map(([icon, name]) => (
        <button key={name} className="tool" disabled title={`${name} — tersedia di Tahap 3`}>{icon}</button>
      ))}
    </nav>
  )
}
