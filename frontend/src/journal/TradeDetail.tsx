// Detail trade (T13B-3): catatan + tag (versi optimistis), lampiran, "Buka di chart". Tanpa tombol order.
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { api, ApiError, type JournalFile, type JournalTrade, type SltpChange } from '../api'
import { Button, IconButton } from '../components/Button'
import { Modal } from '../components/Modal'
import { SLTP_SOURCE, fmtLevel, fmtMoney, fmtR, fmtTime, signClass } from './format'

export const MAX_FILES = 5

export function uploadErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 413) return 'Maks 2 MB'
    if (e.status === 415) return 'File bukan PNG/JPEG'
    if (e.status === 409) return 'Maks 5 lampiran per trade'
    return e.message
  }
  return (e as Error).message
}

export function DisciplineBadges({ t }: { t: Pick<JournalTrade, 'sl_widened' | 'sl_to_be'> }) {
  return (
    <>
      {!!t.sl_widened && <span className="jr-badge jr-badge--warn">SL dilebarkan</span>}
      {!!t.sl_to_be && <span className="jr-badge">SL ke impas</span>}
    </>
  )
}

export function SltpHistory({ acc, pos, seq }: { acc: string; pos: number; seq: number }) {
  const [rows, setRows] = useState<SltpChange[] | null>(null)
  const [compacted, setCompacted] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    setRows(null); setErr('')
    api.journal.sltp(acc, pos, seq).then((r) => { if (live) { setRows(r.changes); setCompacted(!!r.compacted || r.changes.some((c) => c.compacted)) } },
      (e: Error) => { if (live) setErr(e.message) })
    return () => { live = false }
  }, [acc, pos, seq])
  return (
    <section aria-label="Riwayat SL/TP">
      <h4 className="jr-h">Riwayat SL/TP</h4>
      {err && <div role="alert" className="jr-msg warn">{err}</div>}
      {rows && rows.length === 0 && <div className="jr-note-s">Belum ada riwayat (posisi dibuka sebelum Tahap 12 atau saat server mati)</div>}
      {rows && rows.length > 0 && (
        <ul className="jr-sltp">
          {rows.map((c) => (
            <li key={c.id}>
              <span>{fmtTime(c.time_ms)}</span>
              <span>SL {fmtLevel(c.prev_sl)} → {fmtLevel(c.sl)}</span>
              <span>TP {fmtLevel(c.prev_tp)} → {fmtLevel(c.tp)}</span>
              <span className="chip chip--muted">{SLTP_SOURCE[c.source] ?? c.source}</span>
              {!c.exact && <span className="jr-note-s">waktu tidak pasti (server mati)</span>}
            </li>
          ))}
        </ul>
      )}
      {compacted && <div className="jr-note-s">riwayat dipadatkan</div>}
    </section>
  )
}

export function TradeDetail({ trade, accountName, tagSuggestions, onClose, onChanged, onOpenChart, onReplayTrade, replayDisabled }: {
  trade: JournalTrade; accountName: string; tagSuggestions: string[]
  onClose: () => void; onChanged: (patch: Partial<JournalTrade>) => void
  onOpenChart: (t: JournalTrade) => void
  onReplayTrade?: (t: JournalTrade) => void
  replayDisabled?: string   // alasan tombol "Replay trade ini" nonaktif (mis. akun tidak aktif)
}) {
  const noReplay = replayDisabled ?? (!trade.symbol || !trade.open_ms ? 'Trade tanpa simbol/waktu buka' : undefined)
  const [note, setNote] = useState(trade.note)
  const [tags, setTags] = useState<string[]>(trade.tags)
  const [tagInput, setTagInput] = useState('')
  const [version, setVersion] = useState(trade.note_version)
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [files, setFiles] = useState<JournalFile[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [upErr, setUpErr] = useState('')
  const [big, setBig] = useState<JournalFile | null>(null)
  const [confirmDel, setConfirmDel] = useState<JournalFile | null>(null)
  const pick = useRef<HTMLInputElement>(null)
  const { account_id: acc, position_id: pos, seq } = trade

  const loadFiles = () => api.journal.files(acc, pos, seq).then((r) => { setFiles(r.files); onChanged({ files: r.files.length }) }, (e: Error) => setUpErr(e.message))
  useEffect(() => { void loadFiles() }, [acc, pos, seq])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setNote(trade.note); setTags(trade.tags); setVersion(trade.note_version); setMsg(''); setConflict(false) }, [acc, pos, seq])   // eslint-disable-line react-hooks/exhaustive-deps

  const addTag = (t: string) => {
    const v = t.trim()
    if (!v || tags.some((x) => x.toLowerCase() === v.toLowerCase()) || tags.length >= 10) { setTagInput(''); return }
    setTags([...tags, v]); setTagInput('')
  }
  const dirty = note !== trade.note || tags.join('\n') !== trade.tags.join('\n')

  const save = async () => {
    setSaving(true); setMsg('')
    try {
      const r = await api.journal.putNote(acc, pos, seq, { note, tags, version })
      setVersion(r.version); setConflict(false); setMsg('Tersimpan')
      onChanged({ note: r.note, tags: r.tags, note_version: r.version })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setConflict(true)
        setMsg('Catatan diubah di perangkat lain. Muat ulang untuk melihat versi terbaru (tulisanmu belum ditimpa).')
      } else setMsg((e as Error).message)
    } finally { setSaving(false) }
  }
  /** Ambil versi terbaru catatan ini lewat daftar trade akun (kunci trade unik). */
  const reloadNote = async () => {
    try {
      let cursor: number | null = 0
      while (cursor !== null) {
        const r = await api.journal.trades({ accounts: [acc] }, cursor)
        const f = r.trades.find((t) => t.position_id === pos && t.seq === seq)
        if (f) { setNote(f.note); setTags(f.tags); setVersion(f.note_version); setConflict(false); setMsg(''); onChanged({ note: f.note, tags: f.tags, note_version: f.note_version }); return }
        cursor = r.next_cursor
      }
    } catch (e) { setMsg((e as Error).message) }
  }

  const upload = async (file: File) => {
    setUpErr('')
    if (files.length >= MAX_FILES) { setUpErr('Maks 5 lampiran per trade'); return }
    if (file.type !== 'image/png' && file.type !== 'image/jpeg') { setUpErr('File bukan PNG/JPEG'); return }
    if (file.size > 2 * 1024 * 1024) { setUpErr('Maks 2 MB'); return }
    setProgress(0)
    try { await api.journal.upload(acc, pos, seq, file, setProgress); await loadFiles() }
    catch (e) { setUpErr(uploadErrorMessage(e)) }
    finally { setProgress(null) }
  }
  const doDelete = async (f: JournalFile) => {
    setConfirmDel(null)
    try { await api.journal.deleteFile(f.id); await loadFiles() } catch (e) { setUpErr((e as Error).message) }
  }
  const sugg = tagSuggestions.filter((t) => !tags.some((x) => x.toLowerCase() === t.toLowerCase()) && t.toLowerCase().includes(tagInput.toLowerCase())).slice(0, 8)

  return (
    <aside className="jr-detail" aria-label="Detail trade">
      <header className="jr-detail-h">
        <div>
          <b>{trade.symbol} · {trade.side === 'buy' ? 'Buy' : trade.side === 'sell' ? 'Sell' : trade.side}</b>
          <div className="jr-note-s">{accountName} · #{pos}{seq ? `.${seq}` : ''}</div>
        </div>
        <IconButton aria-label="Tutup detail" icon={<X size={16} aria-hidden />} onClick={onClose} />
      </header>
      <dl className="jr-kv">
        <dt>Buka</dt><dd>{fmtTime(trade.open_ms)} @ {trade.open_price}</dd>
        <dt>Tutup</dt><dd>{trade.status === 'closed' ? `${fmtTime(trade.close_ms)} @ ${trade.close_price}` : 'masih terbuka'}</dd>
        <dt>Volume</dt><dd>{trade.volume}</dd>
        <dt>Net</dt><dd className={signClass(trade.net)}>{fmtMoney(trade.net, trade.currency)}</dd>
        <dt>R</dt><dd title={trade.r_multiple == null ? 'Tanpa SL awal' : undefined}>{fmtR(trade.r_multiple)}</dd>
        <dt>Sumber</dt><dd>{trade.source ?? '—'}</dd>
        {(!!trade.sl_widened || !!trade.sl_to_be) && <><dt>Tanda</dt><dd><DisciplineBadges t={trade} /></dd></>}
      </dl>
      <div className="jr-row">
        <Button variant="secondary" onClick={() => onOpenChart(trade)}>Buka di chart</Button>
        {onReplayTrade && (
          <Button variant="secondary" disabled={!!noReplay} title={noReplay} onClick={() => onReplayTrade(trade)}>Replay trade ini</Button>
        )}
      </div>
      {noReplay && onReplayTrade && <div className="jr-note-s">{noReplay}</div>}

      <SltpHistory acc={acc} pos={pos} seq={seq} />

      <h4 className="jr-h">Catatan</h4>
      <textarea className="jr-note" aria-label="Catatan trade" rows={5} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="jr-tags" aria-label="Tag">
        {tags.map((t) => (
          <span key={t} className="chip">{t}<button aria-label={`Hapus tag ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))}>×</button></span>
        ))}
        <input aria-label="Tambah tag" placeholder="tag…" maxLength={24} value={tagInput} onChange={(e) => setTagInput(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagInput) } }} />
      </div>
      {sugg.length > 0 && <div className="jr-sugg">{sugg.map((t) => <button key={t} className="chip chip--btn" onClick={() => addTag(t)}>+ {t}</button>)}</div>}
      <div className="jr-row">
        <Button variant="primary" disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Menyimpan…' : 'Simpan catatan'}</Button>
        {conflict && <Button variant="secondary" onClick={() => void reloadNote()}>Muat ulang</Button>}
      </div>
      {msg && <div role="status" className={`jr-msg ${conflict ? 'warn' : ''}`}>{msg}</div>}

      <h4 className="jr-h">Lampiran ({files.length}/{MAX_FILES})</h4>
      <div className="jr-thumbs">
        {files.map((f) => (
          <div key={f.id} className="jr-thumb">
            <button aria-label="Lihat lampiran" onClick={() => setBig(f)}><img src={api.journal.fileUrl(f.id)} alt="Lampiran trade" width={96} height={64} /></button>
            <button className="jr-thumb-x" aria-label="Hapus lampiran" onClick={() => setConfirmDel(f)}>×</button>
          </div>
        ))}
      </div>
      <input ref={pick} type="file" accept="image/png,image/jpeg" hidden data-testid="jr-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
      <Button variant="secondary" disabled={progress !== null} onClick={() => pick.current?.click()}>Unggah PNG/JPEG…</Button>
      {progress !== null && <div className="jr-prog" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div>}
      {upErr && <div role="alert" className="jr-msg warn">{upErr}</div>}

      {big && (
        <Modal title="Lampiran" onClose={() => setBig(null)}>
          <img src={api.journal.fileUrl(big.id)} alt="Lampiran ukuran penuh" style={{ maxWidth: '100%', maxHeight: '70vh' }} />
        </Modal>
      )}
      {confirmDel && (
        <Modal title="Hapus lampiran?" onClose={() => setConfirmDel(null)}
               footer={<><Button variant="ghost" onClick={() => setConfirmDel(null)}>Batal</Button><Button variant="danger" onClick={() => void doDelete(confirmDel)}>Hapus</Button></>}>
          Lampiran ini dihapus permanen.
        </Modal>
      )}
    </aside>
  )
}
