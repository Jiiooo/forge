// Klien REST + WebSocket untuk backend TradeDesk Tahap 1a.
export const API_BASE: string = import.meta.env.VITE_API ?? 'http://127.0.0.1:8000'
const WS_URL = API_BASE.replace(/^http/, 'ws') + '/ws'

export type AccountState =
  | 'STARTING' | 'HEALTHY' | 'DEGRADED' | 'RESTARTING' | 'IDENTITY_MISMATCH' | 'NEEDS_LOGIN' | 'FAILED'

export interface Health {
  type: 'health'
  account_id: string
  state: AccountState
  detail: string
  restarts: number
  offset_known: boolean
  trade_mode: string | null
  last_tick_age_ms: number | null
}

export interface Account {
  id: string
  broker: string
  login: number
  server: string
  health: Health
}

export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
export interface SymbolRow { name: string; description: string; digits: number; visible: boolean }

export const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'] as const
export type Tf = (typeof TIMEFRAMES)[number]

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(API_BASE + path)
  if (!r.ok) {
    let msg = `${r.status}`
    try { msg = (await r.json()).detail ?? msg } catch { /* bukan JSON */ }
    throw new Error(msg)
  }
  return r.json() as Promise<T>
}

export const getAccounts = () => getJson<Account[]>('/accounts')
export const getSymbols = (accountId: string) =>
  getJson<SymbolRow[]>(`/symbols?account_id=${encodeURIComponent(accountId)}`)
export const getCandles = (accountId: string, symbol: string, tf: Tf, limit = 1000, to?: number) =>
  getJson<{ offset_known: boolean; bars: Bar[] }>(
    `/candles?account_id=${encodeURIComponent(accountId)}&symbol=${encodeURIComponent(symbol)}&tf=${tf}&limit=${limit}` +
      (to !== undefined ? `&to=${to}` : ''),
  )
export const retryAccount = (accountId: string) =>
  fetch(`${API_BASE}/accounts/${encodeURIComponent(accountId)}/retry`, { method: 'POST' })

type BarListener = (bar: Bar) => void
type HealthListener = (h: Health) => void

interface TickEvent { type: 'tick'; account_id: string; symbol: string; bid: number; ask: number; time_ms: number; detected_ms: number }
interface BarEvent extends Bar { type: 'bar'; account_id: string; symbol: string; tf: Tf }

/** Satu koneksi WebSocket bersama; berlangganan ulang otomatis setelah koneksi pulih. */
class Live {
  private ws: WebSocket | null = null
  private subs = new Map<string, { accountId: string; symbol: string; tf: Tf; listeners: Set<BarListener> }>()
  private health = new Set<HealthListener>()
  private lastLatencySent = new Map<string, number>()
  private reconnectTimer: number | undefined

  private key = (a: string, s: string, tf: string) => `${a}|${s}|${tf}`

  private connect() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return
    const ws = new WebSocket(WS_URL)
    this.ws = ws
    ws.onopen = () => {
      for (const s of this.subs.values()) this.send({ type: 'subscribe', account_id: s.accountId, symbol: s.symbol, tf: s.tf })
    }
    ws.onmessage = (m) => this.onMessage(JSON.parse(m.data))
    ws.onclose = () => {
      this.ws = null
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = window.setTimeout(() => this.connect(), 2000)
    }
  }

  private send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  private onMessage(evt: Health | TickEvent | BarEvent | { type: 'error'; error: string }) {
    if (evt.type === 'health') this.health.forEach((l) => l(evt))
    else if (evt.type === 'bar') this.subs.get(this.key(evt.account_id, evt.symbol, evt.tf))?.listeners.forEach((l) => l(evt))
    else if (evt.type === 'tick') {
      // Sampel latensi worker->browser untuk metrics uji beban (maks 1 per detik per akun).
      const now = Date.now()
      if (now - (this.lastLatencySent.get(evt.account_id) ?? 0) >= 1000) {
        this.lastLatencySent.set(evt.account_id, now)
        this.send({ type: 'latency', account_id: evt.account_id, ms: now - evt.detected_ms })
      }
    } else if (evt.type === 'error') console.warn('TradeDesk WS:', evt.error)
  }

  onHealth(l: HealthListener): () => void {
    this.health.add(l)
    this.connect()
    return () => this.health.delete(l)
  }

  subscribeBars(accountId: string, symbol: string, tf: Tf, l: BarListener): () => void {
    const k = this.key(accountId, symbol, tf)
    let s = this.subs.get(k)
    if (!s) {
      s = { accountId, symbol, tf, listeners: new Set() }
      this.subs.set(k, s)
      this.send({ type: 'subscribe', account_id: accountId, symbol, tf })
    }
    s.listeners.add(l)
    this.connect()
    return () => {
      const cur = this.subs.get(k)
      if (!cur) return
      cur.listeners.delete(l)
      if (cur.listeners.size === 0) {
        this.subs.delete(k)
        this.send({ type: 'unsubscribe', account_id: accountId, symbol, tf })
      }
    }
  }
}

export const live = new Live()
