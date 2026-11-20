import { useEffect, useState, type FormEvent } from 'react'
import { api, SetupExists } from './api'
import { CandlestickChart } from 'lucide-react'
import { Button } from './components/Button'

const MIN_LEN = 8

/** Layar masuk. Bila belum ada password: dari PC ini tampil "Buat password"; dari HP diminta membuka PC dulu. */
export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [mode, setMode] = useState<'checking' | 'login' | 'setup' | 'pc-first'>('checking')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    api.authState().then(
      (s) => { if (alive) setMode(s.has_password ? 'login' : s.can_setup ? 'setup' : 'pc-first') },
      () => { if (alive) setMode('login') },   // tidak bisa memeriksa: tampilkan layar masuk biasa (galat jelas muncul saat dicoba)
    )
    return () => { alive = false }
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (mode === 'setup') {
      if (password.length < MIN_LEN) { setError(`Password minimal ${MIN_LEN} karakter.`); return }
      if (password !== again) { setError('Kedua password belum sama. Coba ketik lagi.'); return }
    }
    setBusy(true)
    try {
      if (mode === 'setup') await api.setupPassword(password)
      else await api.login(password)
      onLoggedIn()
    } catch (err) {
      if (err instanceof SetupExists) { setMode('login'); setAgain('') }
      setError((err as Error).message)
      setPassword('')
      setAgain('')
    } finally {
      setBusy(false)
    }
  }

  const brand = <div className="brand"><span className="logo"><CandlestickChart size={20} aria-hidden /></span> TradeDesk</div>

  if (mode === 'checking') {
    return <div className="login"><div className="login-card">{brand}<p className="muted small">Memeriksa…</p></div></div>
  }
  if (mode === 'pc-first') {
    return (
      <div className="login">
        <div className="login-card">
          {brand}
          <p>Buka TradeDesk di PC terlebih dahulu untuk membuat password.</p>
          <p className="muted small">Setelah password dibuat di PC, Anda bisa masuk dari HP dengan password itu.</p>
        </div>
      </div>
    )
  }
  const setup = mode === 'setup'
  return (
    <div className="login">
      <form onSubmit={submit} className="login-card">
        {brand}
        {setup && <h2>Buat password aplikasi</h2>}
        <label htmlFor="pw">{setup ? 'Password baru' : 'Password aplikasi'}</label>
        <input id="pw" type="password" autoFocus autoComplete={setup ? 'new-password' : 'current-password'} value={password}
               onChange={(e) => setPassword(e.target.value)} />
        {setup && (
          <>
            <label htmlFor="pw2">Ulangi password</label>
            <input id="pw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
          </>
        )}
        {error && <div className="error" role="alert">{error}</div>}
        <Button variant="primary" size="lg" type="submit" disabled={busy || !password || (setup && !again)}>
          {setup ? (busy ? 'Menyimpan…' : 'Simpan dan masuk') : (busy ? 'Masuk…' : 'Masuk')}
        </Button>
        <p className="muted small">
          {setup ? `Password ini untuk membuka TradeDesk (minimal ${MIN_LEN} karakter), bukan password akun broker.`
                 : 'Ini password aplikasi TradeDesk, bukan password akun broker.'}
        </p>
      </form>
    </div>
  )
}
