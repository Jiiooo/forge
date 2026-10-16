// Klien REST + WebSocket TradeDesk Tahap 1b. Satu origin: semua lewat /api (Vite dev memproksi ke backend).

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

export interface Account { id: string; broker: string; login: number; server: string; health: Health }
export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
export interface SymbolRow {
  name: string; description: string; digits: number; visible: boolean
  currency_base: string; currency_profit: string; path: string
  canonical: string | null; map_status: 'proposed' | 'confirmed' | null
}
export interface MapRow { broker_symbol: string; canonical: string; status: 'proposed' | 'confirmed' }
export interface Quote { account_id: string; symbol: string; bid: number; ask: number; time_ms: number; detected_ms: number; held_ms: number }

export const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'] as const
export type Tf = (typeof TIMEFRAMES)[number]

export class Unauthorized extends Error {}

let onUnauthorized: () => void = () => {}
/** Dipanggil saat sesi habis (401 atau WS ditutup 1008): App kembali ke halaman login. */
export function setUnauthorizedHandler(f: () => void) { onUnauthorized = f }

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (r.status === 401) {
    onUnauthorized()
    throw new Unauthorized('Sesi habis')
  }
  if (!r.ok) {
    let msg = `${r.status}`
    try { msg = (await r.json()).detail ?? msg } catch { /* bukan JSON */ }
    throw new Error(msg)
  }
  return r.json() as Promise<T>
}

const q = encodeURIComponent

export const api = {
  async login(password: string): Promise<void> {
    const r = await fetch('/api/login', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (!r.ok) {
      let msg = r.status === 401 ? 'Password salah' : `${r.status}`
      try { const d = (await r.json()).detail; if (d && r.status !== 401) msg = d } catch { /* abaikan */ }
      throw new Error(msg)
    }
  },
  logout: () => req<{ ok: boolean }>('POST', '/logout'),
  me: () => req<{ ok: boolean }>('GET', '/me'),
  accounts: () => req<Account[]>('GET', '/accounts'),
  retry: (id: string) => req<{ ok: boolean }>('POST', `/accounts/${q(id)}/retry`),
  symbols: (id: string) => req<SymbolRow[]>('GET', `/symbols?account_id=${q(id)}`),
  symbolMap: (id: string) => req<{ rows: MapRow[]; ambiguous: string[] }>('GET', `/symbol-map?account_id=${q(id)}`),
  putSymbolMap: (id: string, rows: { broker_symbol: string; canonical: string }[]) =>
    req<{ rows: MapRow[] }>('PUT', `/symbol-map/${q(id)}`, { rows }),
  watchlist: (id: string) => req<{ symbols: string[] }>('GET', `/watchlist/${q(id)}`),
  putWatchlist: (id: string, symbols: string[]) => req<{ symbols: string[] }>('PUT', `/watchlist/${q(id)}`, { symbols }),
  uiSettings: () => req<Record<string, unknown>>('GET', '/settings/ui'),
  putUiSettings: (v: unknown) => req<unknown>('PUT', '/settings/ui', v),
  candles: (id: string, symbol: string, tf: Tf, limit = 1000, to?: number) =>
    req<{ offset_known: boolean; bars: Bar[] }>('GET',
      `/candles?account_id=${q(id)}&symbol=${q(symbol)}&tf=${tf}&limit=${limit}` + (to !== undefined ? `&to=${to}` : '')),
}

type Listener<T> = (v: T) => void

/** Satu koneksi WebSocket bersama; berlangganan ulang otomatis setelah koneksi pulih. */
class Live {
  private ws: WebSocket | null = null
  private subs = new Map<string, { accountId: string; symbol: string; tf: Tf | null; listeners: Set<Listener<any>> }>()
  private health = new Set<Listener<Health>>()
  private lastLatencySent = new Map<string, number>()
  private reconnectTimer: number | undefined
  private stopped = false

  private key = (a: string, s: string, tf: string | null) => `${a}|${s}|${tf ?? 'quote'}`

  private connect() {
    if (this.stopped || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`)
    this.ws = ws
    ws.onopen = () => {
      for (const s of this.subs.values()) this.send({ type: 'subscribe', account_id: s.accountId, symbol: s.symbol, tf: s.tf })
    }
    ws.onmessage = (m) => this.onMessage(JSON.parse(m.data))
    ws.onclose = (e) => {
      this.ws = null
      if (this.stopped) return
      if (e.code === 1008) {
        // ditolak/ditutup karena sesi: cek ke server; 401 memicu kembali ke halaman login
        api.me().then(() => this.scheduleReconnect(), () => {})
        return
      }
      this.scheduleReconnect()
    }
  }

  private scheduleReconnect() {
    window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => this.connect(), 2000)
  }

  private send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  private onMessage(evt: { type: string; [k: string]: any }) {
    if (evt.type === 'health') this.health.forEach((l) => l(evt as Health))
    else if (evt.type === 'bar') this.subs.get(this.key(evt.account_id, evt.symbol, evt.tf))?.listeners.forEach((l) => l(evt))
    else if (evt.type === 'quote') {
      this.subs.get(this.key(evt.account_id, evt.symbol, null))?.listeners.forEach((l) => l(evt))
      // sampel latensi transport (tanpa waktu tunda penggabungan) untuk metrics, maks 1/dtk per akun
      const now = Date.now()
      if (now - (this.lastLatencySent.get(evt.account_id) ?? 0) >= 1000) {
        this.lastLatencySent.set(evt.account_id, now)
        this.send({ type: 'latency', account_id: evt.account_id, ms: now - evt.detected_ms - evt.held_ms })
      }
    } else if (evt.type === 'error') console.warn('TradeDesk WS:', evt.error)
  }

  start() { this.stopped = false; this.connect() }

  stop() {
    this.stopped = true
    window.clearTimeout(this.reconnectTimer)
    this.ws?.close()
    this.ws = null
  }

  onHealth(l: Listener<Health>): () => void {
    this.health.add(l)
    return () => this.health.delete(l)
  }

  private subscribe<T>(accountId: string, symbol: string, tf: Tf | null, l: Listener<T>): () => void {
    const k = this.key(accountId, symbol, tf)
    let s = this.subs.get(k)
    if (!s) {
      s = { accountId, symbol, tf, listeners: new Set() }
      this.subs.set(k, s)
      this.send({ type: 'subscribe', account_id: accountId, symbol, tf })
    }
    s.listeners.add(l)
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

  subscribeBars(accountId: string, symbol: string, tf: Tf, l: Listener<Bar>) { return this.subscribe(accountId, symbol, tf, l) }
  subscribeQuotes(accountId: string, symbol: string, l: Listener<Quote>) { return this.subscribe(accountId, symbol, null, l) }
}

export const live = new Live()
