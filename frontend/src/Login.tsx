import { useState, type FormEvent } from 'react'
import { api } from './api'
import { CandlestickChart } from 'lucide-react'
import { Button } from './components/Button'

export function Login({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.login(password)
      onLoggedIn()
    } catch (err) {
      setError((err as Error).message)
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <form onSubmit={submit} className="login-card">
        <div className="brand"><span className="logo"><CandlestickChart size={20} aria-hidden /></span> TradeDesk</div>
        <label htmlFor="pw">Password aplikasi</label>
        <input id="pw" type="password" autoFocus autoComplete="current-password" value={password}
               onChange={(e) => setPassword(e.target.value)} />
        {error && <div className="error" role="alert">{error}</div>}
        <Button variant="primary" size="lg" type="submit" disabled={busy || !password}>{busy ? 'Masuk…' : 'Masuk'}</Button>
        <p className="muted small">Ini password aplikasi TradeDesk, bukan password akun broker.</p>
      </form>
    </div>
  )
}
