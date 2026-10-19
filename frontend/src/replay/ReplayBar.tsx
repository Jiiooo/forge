// Bar replay (Tahap 4 T3): mode pilih bar awal dan mode putar. Slot kontrol trading replay disisakan untuk T4.
import { useEffect } from 'react'
import { SPEEDS } from './controller'
import type { ReplayApi } from './useReplay'

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)

const localValue = (ms: number) => {
  const d = new Date(ms)
  return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const fmtTime = (ms: number) =>
  new Date(ms).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })

export function ReplayBar({ replay: r }: { replay: ReplayApi }) {
  const { mode, state: s } = r

  useEffect(() => {
    if (mode === 'off') return
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      if (e.key === 'Escape' && mode === 'pick') { e.preventDefault(); r.cancelPick(); return }
      if (mode !== 'play') return
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); r.togglePlay(); return }
      if (e.shiftKey && e.key === 'ArrowRight') { e.preventDefault(); r.step(1); return }
      if (e.shiftKey && e.key === 'ArrowLeft') { e.preventDefault(); r.step(-1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (mode === 'off') return null
  const jump = (v: string) => { const t = new Date(v).getTime(); if (Number.isFinite(t)) r.jumpTo(t) }

  if (mode === 'pick') {
    return (
      <div className="rbar" role="toolbar" aria-label="Bar replay">
        <span className="rb-tag">REPLAY</span>
        <span className="rb-hint">✂ Klik bar awal di chart, atau lompat ke tanggal:</span>
        <input type="datetime-local" aria-label="Tanggal mulai" onChange={(e) => e.target.value && jump(e.target.value)} />
        <button aria-label="Batal" title="Batal (Esc)" onClick={r.exit}>✕</button>
      </div>
    )
  }
  const cur = s.cursorTime
  return (
    <div className="rbar" role="toolbar" aria-label="Bar replay">
      <span className="rb-tag">REPLAY</span>
      <button aria-label="Pilih bar awal lagi" title="Pilih bar awal lagi" onClick={r.repick}>✂</button>
      <input type="datetime-local" aria-label="Lompat ke tanggal" title="Lompat ke tanggal" value={cur ? localValue(cur) : ''}
             onChange={(e) => e.target.value && jump(e.target.value)} />
      <span className="vs" />
      <button aria-label="Mundur 1 bar" title="Mundur 1 bar (Shift+←)" disabled={s.loading} onClick={() => r.step(-1)}>⏮</button>
      <button className="rb-play" aria-label={s.playing ? 'Jeda' : 'Putar'} title="Play / pause (Spasi)" disabled={s.loading}
              onClick={r.togglePlay}>{s.playing ? '⏸' : '▶'}</button>
      <button aria-label="Maju 1 bar" title="Maju 1 bar (Shift+→)" disabled={s.loading} onClick={() => r.step(1)}>⏭</button>
      <select aria-label="Kecepatan" value={s.speed} onChange={(e) => r.setSpeed(Number(e.target.value))}>
        {SPEEDS.map((v) => <option key={v} value={v}>{v} bar/dtk</option>)}
      </select>
      <span className="rb-time" aria-live="off">{s.loading ? 'Memuat…' : cur ? fmtTime(cur) : '—'}</span>
      {s.atEnd && <span className="rb-hint">Bar terakhir — tekan ⏩ untuk realtime</span>}
      {s.message && <span className="rb-hint" role="status">{s.message}</span>}
      <span className="rb-slot" data-slot="trading" />
      <span className="vs" />
      <button aria-label="Kembali ke realtime" title="Kembali ke realtime" onClick={r.exit}>⏩</button>
      <button aria-label="Keluar replay" title="Keluar replay" onClick={r.exit}>✕</button>
    </div>
  )
}
