import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type InstalledTerminal } from '../api'
import { Button } from '../components/Button'

const DOWNLOAD_URL = 'https://www.exness.com/metatrader-5/'

/** Langkah "siapkan MetaTrader 5": tampil hanya bila belum siap; memanggil onReady begitu siap (atau bila tak bisa diperiksa). */
export function TerminalSetup({ onReady }: { onReady: () => void }) {
  const [installed, setInstalled] = useState<InstalledTerminal[] | null>(null)
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const readyRef = useRef(onReady)
  readyRef.current = onReady
  const check = useCallback(async () => {
    setBusy(true); setError('')
    try {
      const s = await api.terminalsSetup()
      if (s.template_ok) { readyRef.current(); return }
      setInstalled(s.installed)
      setPick((p) => (s.installed.some((i) => i.path === p) ? p : s.installed[0]?.path ?? ''))
    } catch {
      readyRef.current()    // tidak bisa memeriksa: jangan menahan pengguna; galat jelas muncul saat Tambah akun
    } finally { setBusy(false) }
  }, [])

  useEffect(() => { void check() }, [check])

  async function prepare() {
    setBusy(true); setError('')
    try {
      const s = await api.setupTerminals(pick)
      if (s.template_ok) readyRef.current()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  if (installed === null) return <p className="muted small">Memeriksa komputer Anda…</p>
  if (installed.length === 0) {
    return (
      <div>
        <p><b>Langkah 1.</b> Pasang aplikasi MetaTrader 5 dari broker Anda (misalnya Exness). Setelah selesai terpasang, tekan <b>Periksa lagi</b>.</p>
        <p><a href={DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">Buka halaman unduh MetaTrader 5</a></p>
        {error && <div className="error small" role="alert">{error}</div>}
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void check()}>Periksa lagi</Button>
      </div>
    )
  }
  return (
    <div>
      <p><b>Langkah 2.</b> Siapkan TradeDesk memakai MetaTrader 5 yang sudah terpasang. Aplikasi MetaTrader 5 Anda tidak diubah; TradeDesk hanya membuat salinan sendiri.</p>
      {installed.length > 1 && (
        <label className="field">Pilih MetaTrader 5
          <select aria-label="Pilih MetaTrader 5" value={pick} onChange={(e) => setPick(e.target.value)}>
            {installed.map((i) => <option key={i.path} value={i.path}>{i.name}</option>)}
          </select>
        </label>
      )}
      {installed.length === 1 && <p className="muted small">Ditemukan: {installed[0].name}</p>}
      {error && <div className="error small" role="alert">{error}</div>}
      <Button variant="primary" size="sm" disabled={busy || !pick} onClick={() => void prepare()}>{busy ? 'Menyiapkan…' : 'Siapkan'}</Button>
    </div>
  )
}
