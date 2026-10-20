import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'

const POLL_MS = 10_000

/** Tombol topbar: saklar mati global semua bot (server menolak semua intent). Tidak menutup posisi. */
export function KillSwitch() {
  const [killed, setKilled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => { api.bots.kill().then((r) => setKilled(r.killed)).catch(() => {}) }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  const toggle = async () => {
    if (killed === null || busy) return
    setBusy(true)
    try { setKilled((await api.bots.setKill(!killed)).killed) } catch { load() } finally { setBusy(false) }
  }

  if (killed === null) return null
  return (
    <div className="killsw" role="group" aria-label="Saklar bot">
      <span className={`killsw-st ${killed ? 'off' : 'on'}`} role="status">Bot {killed ? 'MATI' : 'menyala'}</span>
      <button className={killed ? 'killsw-btn resume' : 'killsw-btn'} onClick={toggle} disabled={busy}
              title="Matikan: server menolak semua order bot. Posisi yang terbuka tidak ditutup.">
        {killed ? 'Nyalakan bot' : 'Matikan semua bot'}
      </button>
    </div>
  )
}
