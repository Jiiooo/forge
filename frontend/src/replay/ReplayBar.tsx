// Bar replay (Tahap 4 T3): mode pilih bar awal dan mode putar. Slot kontrol trading replay disisakan untuk T4.
import { useEffect, useState } from 'react'
import { SPEEDS } from './controller'
import { DEFAULT_LOT } from './sim'
import { fmtMoney, type ReplayApi } from './useReplay'
import { FastForward, Scissors, SkipBack, SkipForward, X } from 'lucide-react'
import { ChevronDown, ChevronUp, Pause, Play } from 'lucide-react'
import { Button, IconButton } from '../components/Button'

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
  const [lot, setLot] = useState(String(DEFAULT_LOT))
  const [sl, setSl] = useState('')
  const [tp, setTp] = useState('')
  const [err, setErr] = useState('')
  const [more, setMore] = useState(false) // HP (< 600 px): kontrol trading dibuka-tutup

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
        <span className="rb-hint"><Scissors size={12} aria-hidden /> Klik bar awal di chart, atau lompat ke tanggal:</span>
        <input type="datetime-local" aria-label="Tanggal mulai" onChange={(e) => e.target.value && jump(e.target.value)} />
        <IconButton size="sm" aria-label="Batal" title="Batal (Esc)" onClick={r.exit} icon={<X size={14} aria-hidden />} />
      </div>
    )
  }
  const cur = s.cursorTime
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')))
  const place = (side: 'buy' | 'sell') => {
    const slV = num(sl), tpV = num(tp)
    setErr(r.trade(side, Number(lot.replace(',', '.')), slV, tpV) ?? '')
  }
  const sm = r.sim.summary
  const cur$ = r.sim.currency
  return (
    <div className="rbar" role="toolbar" aria-label="Bar replay">
      <span className="rb-tag">REPLAY</span>
      <IconButton size="sm" aria-label="Pilih bar awal lagi" title="Pilih bar awal lagi" onClick={r.repick} icon={<Scissors size={14} aria-hidden />} />
      <input type="datetime-local" aria-label="Lompat ke tanggal" title="Lompat ke tanggal" value={cur ? localValue(cur) : ''}
             onChange={(e) => e.target.value && jump(e.target.value)} />
      <span className="vs" />
      <IconButton size="sm" aria-label="Mundur 1 bar" title="Mundur 1 bar (Shift+←)" disabled={s.loading} onClick={() => r.step(-1)} icon={<SkipBack size={14} aria-hidden />} />
      <button className="rb-play" aria-label={s.playing ? 'Jeda' : 'Putar'} title="Play / pause (Spasi)" disabled={s.loading}
              onClick={r.togglePlay}>{s.playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}</button>
      <IconButton size="sm" aria-label="Maju 1 bar" title="Maju 1 bar (Shift+→)" disabled={s.loading} onClick={() => r.step(1)} icon={<SkipForward size={14} aria-hidden />} />
      <select aria-label="Kecepatan" value={s.speed} onChange={(e) => r.setSpeed(Number(e.target.value))}>
        {SPEEDS.map((v) => <option key={v} value={v}>{v} bar/dtk</option>)}
      </select>
      <span className="rb-time" aria-live="off">{s.loading ? 'Memuat…' : cur ? fmtTime(cur) : '—'}</span>
      {s.atEnd && <span className="rb-hint">Bar terakhir — tekan tombol realtime</span>}
      {s.message && <span className="rb-hint" role="status">{s.message}</span>}
      <span className={`rb-slot${more ? ' open' : ''}`} data-slot="trading">
        <input className="rb-num" aria-label="Lot replay" title="Lot replay" inputMode="decimal" value={lot} onChange={(e) => setLot(e.target.value)} />
        <input className="rb-num" aria-label="SL replay" placeholder="SL" title="SL (opsional)" inputMode="decimal" value={sl} onChange={(e) => setSl(e.target.value)} />
        <input className="rb-num" aria-label="TP replay" placeholder="TP" title="TP (opsional)" inputMode="decimal" value={tp} onChange={(e) => setTp(e.target.value)} />
        <Button variant="sell" size="sm" disabled={!r.sim.ready || s.loading} onClick={() => place('sell')}>SELL</Button>
        <Button variant="buy" size="sm" disabled={!r.sim.ready || s.loading} onClick={() => place('buy')}>BUY</Button>
        <Button variant="secondary" size="sm" disabled={!r.sim.hasOpen} title="Tutup semua posisi replay" onClick={r.flat}>Flat</Button>
        <span className="rb-pl" aria-label="Ringkasan replay">
          Terbuka <b className={r.sim.floating >= 0 ? 'up' : 'down'}>{fmtMoney(r.sim.floating)}</b> · Hasil <b className={sm.result >= 0 ? 'up' : 'down'}>{fmtMoney(sm.result)}</b> {cur$}
          {' '}· {sm.n} trx{sm.winRate !== null && <>, WR {Math.round(sm.winRate)}%</>}
        </span>
        {r.sim.positions.map((p) => (
          <span key={p.id} className="rb-pos">
            <span className={`side-b ${p.side}`}>{p.side.toUpperCase()}</span> {p.lot} <b className={p.pl >= 0 ? 'up' : 'down'}>{fmtMoney(p.pl)}</b>
            <IconButton size="sm" aria-label={`Tutup posisi ${p.side} ${p.lot}`} title="Tutup posisi ini" onClick={() => r.closePos(p.id)} icon={<X size={14} aria-hidden />} />
          </span>
        ))}
        {(err || r.sim.message) && <span className="rb-hint" role="alert">{err || r.sim.message}</span>}
      </span>
      <span className="vs" />
      <button className="rb-more" aria-label="Kontrol trading replay" aria-expanded={more} onClick={() => setMore((v) => !v)}>BUY/SELL {more ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}</button>
      <IconButton className="rb-rt" aria-label="Kembali ke realtime" title="Kembali ke realtime" onClick={r.exit} icon={<FastForward size={14} aria-hidden />} />
      <IconButton size="sm" aria-label="Keluar replay" title="Keluar replay" onClick={r.exit} icon={<X size={14} aria-hidden />} />
    </div>
  )
}
