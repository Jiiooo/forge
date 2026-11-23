// Pemilih timeframe di topbar (T17-1): tombol favorit + ▾ daftar lengkap per grup (☆ = favorit) + pintasan ketik angka+huruf.
import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Star } from 'lucide-react'
import { DEFAULT_FAVORITES, TF_GROUPS, describeCustom, isCustomTf, isTf, parseTfShortcut, tfLabel, tfMs, type CustomUnit, type Tf } from '../timeframes'

/** Favorit tersimpan → daftar yang dipakai; belum pernah diubah = 9 TF bawaan; nama tak dikenal dibuang. */
export function effectiveTfFavorites(saved: readonly string[] | undefined): Tf[] {
  if (!Array.isArray(saved)) return [...DEFAULT_FAVORITES]
  return [...new Set(saved.filter(isTf))]
}
export function toggleTfFavorite(favs: readonly Tf[], tf: Tf): Tf[] {
  return favs.includes(tf) ? favs.filter((f) => f !== tf) : [...favs, tf]
}

interface Props { value: Tf; favorites: Tf[]; onChange: (tf: Tf) => void; onToggleFav: (tf: Tf) => void }

export function TfPicker({ value, favorites, onChange, onToggleFav }: Props) {
  const [open, setOpen] = useState(false)
  const [making, setMaking] = useState(false)
  const [unit, setUnit] = useState<CustomUnit>('M')
  const [num, setNum] = useState('')
  const [pos, setPos] = useState({ top: 46, left: 8 })
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const shown = favorites.includes(value) ? favorites : [...favorites, value]
  useLayoutEffect(() => {
    if (!open) return
    const b = btn.current?.getBoundingClientRect()
    if (b) setPos({ top: b.bottom + 4, left: Math.max(8, Math.min(b.left, window.innerWidth - 270)) })
  }, [open])
  useEffect(() => {
    if (!open) { setMaking(false); return }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!btn.current?.contains(t) && !menu.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  // Pintasan: ketik angka lalu huruf (mis. 2 lalu h = H2). Diabaikan saat mengetik di kolom isian.
  const cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    let buf = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (/\d/.test(e.key)) {
        buf = (buf + e.key).slice(-4)
      } else if (buf) {
        const tf = parseTfShortcut(buf + e.key)
        buf = ''
        if (tf) { e.preventDefault(); cb.current(tf) }
      } else return
      clearTimeout(timer)
      timer = setTimeout(() => { buf = '' }, 1500)
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(timer) }
  }, [])

  const customList = [...new Set([...favorites, value].filter(isCustomTf))].sort((a, b) => tfMs(a) - tfMs(b))
  const draft = describeCustom(unit, num)
  const makeIt = () => {
    if (!draft.tf) return
    if (!favorites.includes(draft.tf)) onToggleFav(draft.tf)   // supaya tidak hilang dari daftar; ☆ untuk melepas
    onChange(draft.tf)
    setNum('')
    setOpen(false)
  }
  const renderRow = (t: Tf) => {
    const fav = favorites.includes(t)
    return (
      <div key={t} className="ctype-row">
        <button type="button" role="menuitemradio" aria-checked={value === t} className="menu-item grow"
                onClick={() => { onChange(t); setOpen(false) }}>
          <b>{t}</b><span className="grow muted small">{tfLabel(t)}</span>
          {value === t && <Check size={14} aria-hidden />}
        </button>
        <button type="button" className={`ctype-star${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={`Favorit ${t}`}
                title={fav ? 'Hapus dari tombol cepat' : 'Jadikan tombol cepat di topbar'} onClick={() => onToggleFav(t)}>
          <Star size={14} aria-hidden fill={fav ? 'currentColor' : 'none'} />
        </button>
      </div>
    )
  }

  return (
    <>
      <div className="tfs seg-ctl tf-favs" role="group" aria-label="Timeframe favorit">
        {shown.map((t) => (
          <button key={t} className={t === value ? 'on' : ''} aria-pressed={t === value} onClick={() => onChange(t)}>{t}</button>
        ))}
      </div>
      <button ref={btn} type="button" className={`btn btn--ghost btn--sm tf-more${open ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={open}
              aria-label={`Timeframe: ${tfLabel(value)}. Buka daftar lengkap`} title="Semua timeframe (ketik angka + huruf, mis. 2 lalu H)"
              onClick={() => setOpen(!open)}>
        <span className="tf-cur">{value}</span><ChevronDown size={12} aria-hidden />
      </button>
      {open && createPortal(
        <div className="menu tf-menu" ref={menu} role="menu" aria-label="Pilih timeframe" style={pos}>
          {TF_GROUPS.map((g) => (
            <div key={g.group} className="tf-menu-group" role="group" aria-label={g.group}>
              <div className="tf-menu-title">{g.group}</div>
              {g.tfs.map((t) => renderRow(t))}
            </div>
          ))}
          {customList.length > 0 && (
            <div className="tf-menu-group" role="group" aria-label="Buatan sendiri">
              <div className="tf-menu-title">Buatan sendiri</div>
              {customList.map((t) => renderRow(t))}
            </div>
          )}
          <div className="tf-menu-group">
            {!making
              ? <button type="button" role="menuitem" className="menu-item" onClick={() => setMaking(true)}>Buat timeframe sendiri…</button>
              : (
                <form className="tf-make" onSubmit={(e) => { e.preventDefault(); makeIt() }}>
                  <div className="tf-menu-title">Buat timeframe sendiri</div>
                  <div className="tf-make-row">
                    <input inputMode="numeric" autoFocus maxLength={4} aria-label="Angka" placeholder="mis. 45" value={num}
                           onChange={(e) => setNum(e.target.value)} style={{ width: 70 }} />
                    <select aria-label="Satuan" value={unit} onChange={(e) => setUnit(e.target.value as CustomUnit)}>
                      <option value="M">menit</option><option value="H">jam</option><option value="D">hari</option>
                    </select>
                    <button type="submit" className="btn btn--sm btn--primary" disabled={!draft.tf}>Pakai</button>
                  </div>
                  <div className={`small ${draft.error ? 'error' : 'muted'}`} role="status">{draft.error || draft.preview || 'Contoh: 45 menit, 5 jam, 2 hari.'}</div>
                </form>
              )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
