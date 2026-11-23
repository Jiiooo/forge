// Klien REST + WebSocket Forge. Satu origin: semua lewat /api (Vite dev memproksi ke backend).
// Tahap 2: perintah trading wajib header X-Forge (CSRF); server memblokir akun selain demo.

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
  id: string; broker: string; login: number; server: string; health: Health
  trade_mode?: string | null   // T7A-3: dari heartbeat worker; null bila belum diketahui
  deletable?: boolean          // false bila ini akun terakhir
  terminal_dir?: string        // folder terminal yang dihapus permanen bersama akun
  real_trading?: RealKeys      // T7A-5: status kunci trading real (kunci 1 server, kunci 2 akun)
}
export interface RealKeys { server_allowed: boolean; account_enabled: boolean; identity_ok: boolean }

// ---- T7A-3: tambah / hapus akun ----
export type PendingState =
  | 'COPYING' | 'WAITING_LOGIN' | 'IDENTIFIED' | 'ADDED' | 'CANCELLED' | 'TIMED_OUT' | 'FAILED' | 'REJECTED_DUPLICATE'
/** Mode hemat (T16-2): `on` pilihan sekarang, `applied` yang dipakai aplikasi yang sedang berjalan. */
export interface EcoState { available: boolean; on: boolean; applied: boolean; offer: boolean; ram_gb: number | null }

export interface PendingIdentity { login: number; server: string; company: string; name: string; trade_mode: string; currency: string }
export interface PendingAccount { id: string; state: PendingState; attempts: number; detail: string; identity?: PendingIdentity }
export interface DeleteResult { ok: boolean; folder_deleted: boolean; folder_detail: string; from_file: boolean }
export interface AccountsChanged { type: 'accounts_changed' }
export interface CustomIndicator {
  id: string; name: string; source: string; engine: string; engine_version: string
  version: number; created_at: number; updated_at: number
}
export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
export interface SymbolRow {
  name: string; description: string; digits: number; visible: boolean
  currency_base: string; currency_profit: string; path: string
  canonical: string | null; map_status: 'proposed' | 'confirmed' | null
}
export interface MapRow { broker_symbol: string; canonical: string; status: 'proposed' | 'confirmed' }
export interface Quote { account_id: string; symbol: string; bid: number; ask: number; time_ms: number; detected_ms: number; held_ms: number }

import type { Drawing, ServerDrawing } from './drawing/store'
import type { DrawingTemplate } from './drawing/templates'

// ---- Tahap 2: trading ----
export type Side = 'buy' | 'sell'
export type OrderType = 'market' | 'limit' | 'stop'
export type CommandKind = 'open' | 'close' | 'modify_sltp' | 'modify_pending' | 'cancel_pending' | 'close_by'
export type CommandStatus = 'QUEUED' | 'SENDING' | 'FILLED' | 'PLACED' | 'DONE' | 'REJECTED' | 'NOT_EXECUTED' | 'UNKNOWN'
export interface Command {
  client_id: string; account_id: string; kind: CommandKind; request: Record<string, any>; status: CommandStatus
  created_at: number; finished_at: number | null; retcode: number | null; retcode_text: string | null
  order_ticket: number | null; deal_ticket: number | null; position_ticket: number | null; filled_volume: number | null
  candidates: { ticket: number; source?: string; volume?: number }[]; resolved_by: string | null
}
export interface Position {
  ticket: number; symbol: string; side: Side; volume: number; price_open: number; price_current: number
  sl: number; tp: number; swap: number; profit: number; time_ms: number; comment: string; magic: number
  bot?: boolean   // T11: dibuka bot (server menandai); Bulk Operations tidak menyentuhnya
}
export interface PendingOrder {
  ticket: number; symbol: string; side: Side; type: 'limit' | 'stop' | 'stop_limit' | 'other'; volume: number; price_open: number
  sl: number; tp: number; time_setup_ms: number; comment: string; magic: number; bot?: boolean
}
export interface AccountSnap {
  account_id: string; balance: number; equity: number; margin: number; margin_free: number; margin_level: number
  profit: number; currency: string; leverage: number; trade_mode: string | null
  margin_mode?: 'hedging' | 'netting' | 'exchange' | null   // T11: Close by hanya hedging
}
export interface SymbolSpec {
  name: string; digits: number; point: number; volume_min: number; volume_max: number; volume_step: number
  trade_stops_level: number; trade_contract_size: number; filling_mode: number; bid: number; ask: number
  trade_tick_value?: number; trade_tick_size?: number; currency_profit?: string
}

// ---- Tahap 4: alert harga + Web Push ----
export type AlertCond = 'cross' | 'up' | 'down'
export type AlertKind = 'price' | 'drawing' | 'indicator'
export type AlertRef =
  | { drawing_id: string; tool: string; tf: Tf; points: { t: number; p: number }[]; line: 'main' | 'upper' | 'lower' }
  | { ind: 'rsi' | 'sma' | 'ema'; n: number; tf: Tf; value?: number }
  | Mt5AlertRef
/** Alert indikator MT5 (T8B): buffer + kondisi; `other` = buffer lain di indikator yang sama atau di indikator MT5 lain. */
export type Mt5AlertOp = 'cross_value' | 'cross_buffer' | 'color_change' | 'direction_change'
export interface Mt5AlertRef {
  type: string; inputs: Record<string, number | string | boolean>; tf: Tf; buffer: string; op: Mt5AlertOp
  value?: number; color?: number
  other?: { buffer: string } | { type: string; inputs: Record<string, number | string | boolean>; buffer: string }
}
export interface AlertRow {
  id: string; account_id: string; symbol: string; cond: AlertCond; price: number; ref_side: number; message: string
  kind?: AlertKind; ref?: AlertRef | null
  eval_error?: string | null   // T8B-0: server gagal menghitung alert MT5 → tidak dipantau
  status: 'active' | 'fired' | 'cancelled'; version: number; created_at: number; updated_at: number
  fired_at: number | null; fired_price: number | null
}
export interface AlertFired { id: string; account_id: string; symbol: string; price: number; message: string; fired_at: number }
export interface AlertsChanged { account_id: string; monitored: boolean }
export interface PushSubscriptionBody { endpoint: string; keys: { p256dh: string; auth: string }; label?: string }

// ---- Tahap 4: sesi replay trading simulasi ----
export interface ReplaySessionBody {
  id: string; account_id: string; symbol: string; tf: Tf; start_ms: number; end_ms: number
  trades: Record<string, unknown>[]; result: number; win_rate: number | null; summary: Record<string, unknown>
}
export interface ReplaySessionRow {
  id: string; account_id: string; symbol: string; tf: Tf; start_ms: number; end_ms: number; result: number
  win_rate: number | null; summary: Record<string, number | null>; created_at: number; n_trades?: number
  trades?: Record<string, any>[]
}
export interface TradeSettings { max_lot: number; deviation: number; one_click: boolean }
export interface Deal {
  ticket: number; order: number; position_id: number; symbol: string; side: Side | 'other'; entry: string
  volume: number; price: number; profit: number; swap: number; commission: number; time_ms: number; comment: string
}
export type RiskBasis = 'balance' | 'equity'
export interface CalcResult {
  volume: number; risk_money: number; risk_pct: number; margin: number | null; currency: string; note: string
  loss_per_lot?: number; basis?: RiskBasis; basis_value?: number; capped_by?: 'volume_max' | 'max_lot' | null   // T14A-1
}
// ---- Tahap 5 (T5-8): cockpit multi-akun ----
export interface CockpitIdea {
  canonical: string; side: Side; entry_type: 'market' | 'limit'; entry?: number; sl: number; tp?: number
  risk: { pct: number } | { usd: number }
}
export interface CockpitRow {
  account_id: string; label: string; broker_symbol: string | null; entry: number | null; lot: number | null
  risk_usd: number | null; risk_pct_real: number | null; margin: number | null; free_margin_after: number | null
  spread_points: number | null; blocked: string | null
  mode?: string | null         // T7A-5: trade_mode akun (REAL ditandai di cockpit)
}
export interface OpenRiskItem { kind: 'position' | 'order'; ticket: number; symbol: string; risk_usd: number | null; no_sl: boolean }
export interface OpenRisk {
  accounts: { account_id: string; label: string; currency: string; risk_usd: number; no_sl_count: number; items: OpenRiskItem[]; ready: boolean }[]
  total_usd: number
}
export type TradeEvent =
  | ({ type: 'account' } & AccountSnap)
  | { type: 'positions'; account_id: string; items: Position[] }
  | { type: 'orders'; account_id: string; items: PendingOrder[] }
  | { type: 'command'; account_id: string; command: Command }


// ---- T11: Bulk Operations ----
export type BulkActionId = 'close_all' | 'close_profit' | 'close_loss' | 'close_side' | 'close_symbol' | 'close_symbol_side' | 'close_by'
  | 'delete_all' | 'delete_limit' | 'delete_stop' | 'delete_stop_limit'
export interface BulkItem {
  id: number; ticket: number; ticket_by: number | null; client_id: string | null
  status: 'PENDING' | 'SENDING' | 'OK' | 'FAILED' | 'SKIPPED' | 'UNKNOWN'
  reason: string; pnl: number | null; volume: number | null; symbol: string | null
}
export interface BulkRun {
  bulk_id: string; account_id: string; action: BulkActionId; status: 'RUNNING' | 'DONE' | 'STOPPED'; summary: string
  items: BulkItem[]; total: number; done: number; ok: number; failed: number
}
export interface BulkBody { account_id: string; bulk_id: string; action: BulkActionId; symbol?: string; side?: Side; tickets: number[] }

// ---- bot strategi demo-only (Tahap 6, T6-3) ----
export type BotState = 'STOPPED' | 'RUNNING' | 'PAUSED' | 'PAUSED_UNCERTAIN' | 'HALTED_DAILY_LOSS' | 'BLOCKED_REAL'
export interface BotLimits { lot_max: number; risk_pct: number; daily_loss_pct: number; max_positions: number }
export interface BotRow {
  id: string; strategy: string; account_id: string; symbol: string; tf: string
  params: Record<string, any>; limits: BotLimits; state: BotState; state_reason: string; updated_at: number
  resuming: boolean; open_count: number
  allow_real?: boolean         // T7A-5: kunci 3 (saklar bot di akun real)
  mode?: string | null         // trade_mode akun bot
  pnl_today: { realized: number; floating: number; total: number; day: number } | null
}
export interface BotListing {
  bots: BotRow[]; killed: boolean
  defaults: { limits: BotLimits; strategies: Record<string, Record<string, any>> }
}
export interface BotPreviewEntry { t: number; conflict: boolean; intents: { action: string; side: string; sl: number | null; tp: number | null }[] }
export interface BotPreview { entries: BotPreviewEntry[]; warmup_ok: boolean; min_bars: number; bars: number }
export interface BotEvent { id: number; t: number; kind: string; detail: Record<string, unknown> }

/** client_id 8 karakter [a-z0-9]: dibuat sekali per order, dipakai ulang bila POST diulang (idempotensi). */
export function newClientId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const b = new Uint8Array(8)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => chars[x % chars.length]).join('')
}

export const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'] as const
export type Tf = (typeof TIMEFRAMES)[number]

export interface LayoutMeta { id: string; name: string; version: number; updated_at: number }
export interface ServerLayout extends LayoutMeta { doc: unknown; created_at: number }

export class Unauthorized extends Error {}
/** Respons HTTP bukan 2xx; `status` dipakai untuk membedakan konflik (409) dari gangguan sementara (5xx). */
export class ApiError extends Error {
  status: number
  extra: Record<string, unknown>   // detail terstruktur dari server (mis. needs_force)
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra }
}

export class SetupExists extends Error {}
export interface InstalledTerminal { name: string; path: string; broker: string }
export interface TerminalsSetup { template_ok: boolean; installed: InstalledTerminal[] }

let onUnauthorized: () => void = () => {}
/** Dipanggil saat sesi habis (401 atau WS ditutup 1008): App kembali ke halaman login. */
export function setUnauthorizedHandler(f: () => void) { onUnauthorized = f }

export const SERVER_DOWN_MSG =
  'Server Forge tidak berjalan atau tidak bisa dihubungi. Buka Forge lewat shortcut desktop, atau jalankan server (lihat docs/autostart.md).'

/** fetch yang mengubah kegagalan jaringan (TypeError "Failed to fetch") menjadi pesan yang bisa ditindaklanjuti. */
async function netFetch(input: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (e) {
    if (e instanceof TypeError) throw new Error(SERVER_DOWN_MSG)
    throw e
  }
}

async function req<T>(method: string, path: string, body?: unknown, trade = false, keepalive = false): Promise<T> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (trade) headers['X-Forge'] = '1'
  const r = await netFetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    keepalive,
  })
  if (r.status === 401) {
    onUnauthorized()
    throw new Unauthorized('Sesi habis')
  }
  if (!r.ok) {
    let msg = `${r.status}`
    let extra: Record<string, unknown> = {}
    try {
      const d = (await r.json()).detail
      if (d && typeof d === 'object' && !Array.isArray(d)) { msg = String(d.message ?? msg); extra = d } else if (d) msg = typeof d === 'string' ? d : JSON.stringify(d)
    } catch { /* bukan JSON */ }
    throw new ApiError(r.status, msg, extra)
  }
  return r.json() as Promise<T>
}

const q = encodeURIComponent

// ---- T13B-3: jurnal ----
export interface JournalTrade {
  account_id: string; position_id: number; seq: number; symbol: string | null; side: string | null
  open_ms: number | null; close_ms: number | null; volume: number; open_price: number; close_price: number | null
  initial_sl: number | null; initial_tp?: number | null; tp_source?: string | null; sl_widened?: number; sl_to_be?: number; net: number; r_multiple: number | null; source: string | null; status: string
  note: string; tags: string[]; note_version: number; files: number; currency: string
}
export interface JournalFilter { accounts?: string[]; from?: number | null; to?: number | null; symbol?: string; source?: string; tag?: string; slWidened?: boolean; slToBe?: boolean }
export interface SltpChange { id: number; time_ms: number; sl: number | null; tp: number | null; prev_sl: number | null; prev_tp: number | null; source: string; client_id: string | null; exact: number; compacted: number }
export interface JournalGroupRow { key: string | number; count: number; wins: number; win_rate: number; net: number; avg_r: number | null; r_count: number }
export interface JournalSummary {
  count: number; wins: number; losses: number; win_rate: number | null; profit_factor: number | null
  net: number; expectancy: number | null; avg_r: number | null; r_count: number; max_drawdown: number; max_drawdown_pct: number | null
  equity: number[]
}
export interface JournalStats {
  tz: string
  discipline?: { sl_widened: number; sl_to_be: number }
  currencies: Record<string, { summary: JournalSummary; groups: { symbol: JournalGroupRow[]; hour: JournalGroupRow[]; weekday: JournalGroupRow[]; session: JournalGroupRow[] } }>
  sessions: Record<string, [number, number]>
}
export interface JournalSyncStatus { account_id: string; last_ms: number | null; last_run_ms: number | null; error: string | null; initial_done: boolean; progress_pct: number; deals: number }
export interface JournalNote { note: string; tags: string[]; version: number }
export interface JournalFile { id: string; mime: string; bytes: number; created_at: number }

export function journalQuery(f: JournalFilter, extra: Record<string, string | number> = {}): string {
  const p = new URLSearchParams()
  if (f.accounts?.length) p.set('accounts', f.accounts.join(','))
  if (f.from != null) p.set('from', String(f.from))
  if (f.to != null) p.set('to', String(f.to))
  if (f.symbol) p.set('symbol', f.symbol)
  if (f.source) p.set('source', f.source)
  if (f.tag) p.set('tag', f.tag)
  if (f.slWidened) p.set('sl_widened', 'true')
  if (f.slToBe) p.set('sl_to_be', 'true')
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v))
  return p.toString()
}

/** Unggah mentah (PNG/JPEG) dengan progres; galat dilempar sebagai ApiError (status 409/413/415). */
function uploadJournalFile(account: string, position: number, seq: number, blob: Blob, onProgress?: (pct: number) => void): Promise<JournalFile> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('POST', `/api/journal/files/${encodeURIComponent(account)}/${position}?seq=${seq}`)
    x.withCredentials = true
    x.setRequestHeader('Content-Type', blob.type || 'image/png')
    x.setRequestHeader('X-Forge', '1')
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded * 100) / e.total)) }
    x.onerror = () => reject(new Error(SERVER_DOWN_MSG))
    x.onload = () => {
      if (x.status === 401) { onUnauthorized(); reject(new Unauthorized('Sesi habis')); return }
      let body: any = null
      try { body = JSON.parse(x.responseText) } catch { /* bukan JSON */ }
      if (x.status >= 200 && x.status < 300) { resolve(body as JournalFile); return }
      const d = body?.detail
      reject(new ApiError(x.status, typeof d === 'string' ? d : String(d?.message ?? x.status)))
    }
    x.send(blob)
  })
}

const journal = {
  trades: (f: JournalFilter, cursor = 0) => req<{ trades: JournalTrade[]; next_cursor: number | null }>('GET', `/journal/trades?${journalQuery(f, { cursor })}`),
  stats: (f: JournalFilter, tz: string) => req<JournalStats>('GET', `/journal/stats?${journalQuery(f, { tz })}`),
  exportUrl: (f: JournalFilter) => `/api/journal/export.csv?${journalQuery(f)}`,
  syncStatus: () => req<{ accounts: JournalSyncStatus[] }>('GET', '/journal/sync'),
  syncNow: (account: string) => req<{ result: unknown }>('POST', `/journal/sync/${q(account)}`, {}, true),
  putNote: (account: string, position: number, seq: number, body: { note: string; tags: string[]; version: number }) =>
    req<JournalNote>('PUT', `/journal/notes/${q(account)}/${position}?seq=${seq}`, body, true),
  files: (account: string, position: number, seq: number) => req<{ files: JournalFile[] }>('GET', `/journal/files/${q(account)}/${position}?seq=${seq}`),
  deals: (account: string, position: number, seq: number) =>
    req<{ deals: { ticket: number; time_ms: number; entry: string; side: string; price: number; volume: number; profit: number }[] }>('GET', `/journal/trades/${q(account)}/${position}/deals?seq=${seq}`),
  sltp: (account: string, position: number, seq: number) =>
    req<{ changes: SltpChange[]; compacted: boolean }>('GET', `/journal/trades/${q(account)}/${position}/sltp?seq=${seq}`),
  fileUrl: (id: string) => `/api/journal/files/${id}`,
  upload: uploadJournalFile,
  deleteFile: (id: string) => req<{ ok: boolean }>('DELETE', `/journal/files/${id}`, undefined, true),
}

export const api = {
  async login(password: string): Promise<void> {
    const r = await netFetch('/api/login', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (!r.ok) {
      if (r.status === 401) throw new Error('Password salah')
      let detail = ''
      try { const d = (await r.json()).detail; if (typeof d === 'string') detail = d } catch { /* abaikan */ }
      throw new Error(r.status >= 500 ? `Server error (${r.status}): ${detail || 'tanpa keterangan'}` : (detail || `Gagal masuk (${r.status})`))
    }
  },
  async authState(): Promise<{ has_password: boolean; can_setup: boolean }> {
    const r = await netFetch('/api/auth/state', { credentials: 'same-origin' })
    if (!r.ok) throw new Error(`Gagal memeriksa status (${r.status})`)
    return r.json()
  },
  /** Password pertama (hanya dari PC ini, hanya bila belum ada password). Sukses = langsung masuk. */
  async setupPassword(password: string): Promise<void> {
    const r = await netFetch('/api/auth/setup', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Forge': '1' },
      body: JSON.stringify({ password }),
    })
    if (!r.ok) {
      let detail = ''
      try { const d = (await r.json()).detail; if (typeof d === 'string') detail = d } catch { /* abaikan */ }
      if (r.status === 409) throw new SetupExists(detail || 'Password sudah dibuat. Silakan masuk.')
      throw new Error(detail || `Gagal membuat password (${r.status})`)
    }
  },
  terminalsSetup: () => req<TerminalsSetup>('GET', '/terminals/setup'),
  setupTerminals: (source: string) => req<TerminalsSetup>('POST', '/terminals/setup', { source }, true),
  journal,
  logout: () => req<{ ok: boolean }>('POST', '/logout', {}, true),
  me: () => req<{ ok: boolean }>('GET', '/me'),
  accounts: () => req<Account[]>('GET', '/accounts'),
  retry: (id: string) => req<{ ok: boolean }>('POST', `/accounts/${q(id)}/retry`, {}, true),
  pendingAccount: () => req<PendingAccount | null>('GET', '/accounts/pending'),
  startAddAccount: (id: string, label?: string) => req<PendingAccount>('POST', '/accounts/pending', { id, label: label || null }, true),
  confirmAddAccount: () => req<PendingAccount>('POST', '/accounts/pending/confirm', {}, true),
  cancelAddAccount: () => req<PendingAccount>('POST', '/accounts/pending/cancel', {}, true),
  setRealTrading: (id: string, enable: boolean, confirmId?: string, password?: string) =>
    req<RealKeys>('POST', `/accounts/${q(id)}/real-trading`, enable ? { enable, confirm_id: confirmId, password } : { enable }, true),
  deleteAccount: (id: string, confirmId: string, forceUnverified = false) =>
    req<DeleteResult>('DELETE', `/accounts/${q(id)}`, { confirm_id: confirmId, force_unverified: forceUnverified }, true),
  symbols: (id: string) => req<SymbolRow[]>('GET', `/symbols?account_id=${q(id)}`),
  symbolMap: (id: string) => req<{ rows: MapRow[]; ambiguous: string[] }>('GET', `/symbol-map?account_id=${q(id)}`),
  putSymbolMap: (id: string, rows: { broker_symbol: string; canonical: string }[]) =>
    req<{ rows: MapRow[] }>('PUT', `/symbol-map/${q(id)}`, { rows }, true),
  watchlist: (id: string) => req<{ symbols: string[] }>('GET', `/watchlist/${q(id)}`),
  putWatchlist: (id: string, symbols: string[]) => req<{ symbols: string[] }>('PUT', `/watchlist/${q(id)}`, { symbols }, true),
  eco: () => req<EcoState>('GET', '/eco'),
  putEco: (v: { on?: boolean; asked?: boolean }) => req<EcoState>('PUT', '/eco', v, true),
  uiSettings: () => req<Record<string, unknown>>('GET', '/settings/ui'),
  putUiSettings: (v: unknown) => req<unknown>('PUT', '/settings/ui', v, true),
  cockpitPreview: (idea: CockpitIdea) => req<{ idea: CockpitIdea; accounts: CockpitRow[] }>('POST', '/cockpit/preview', idea, true),
  cockpitOpenRisk: () => req<OpenRisk>('GET', '/cockpit/open-risk'),
  candles: (id: string, symbol: string, tf: Tf, limit = 1000, to?: number) =>
    req<{ offset_known: boolean; bars: Bar[] }>('GET',
      `/candles?account_id=${q(id)}&symbol=${q(symbol)}&tf=${tf}&limit=${limit}` + (to !== undefined ? `&to=${to}` : '')),
  volumeProfile: (id: string, symbol: string, from: number, to: number, bins = 70) =>
    req<import('./drawing/tickProfile').ProfileData>('GET',
      `/volume-profile?account_id=${q(id)}&symbol=${q(symbol)}&from=${from}&to=${to}&bins=${bins}`),
  // ---- trading ----
  symbolInfo: (id: string, symbol: string) => req<SymbolSpec>('GET', `/symbol-info?account_id=${q(id)}&symbol=${q(symbol)}`),
  calc: (body: { account_id: string; symbol: string; side: Side; price: number; sl: number; volume?: number; risk_pct?: number; risk_money?: number; basis?: RiskBasis }) =>
    req<CalcResult>('POST', '/calc', body, true),
  commands: (id: string, limit = 100) => req<Command[]>('GET', `/commands?account_id=${q(id)}&limit=${limit}`),
  createCommand: (client_id: string, account_id: string, kind: CommandKind, request: Record<string, unknown>) =>
    req<{ command: Command; created: boolean }>('POST', '/commands', { client_id, account_id, kind, request }, true),
  resolve: (client_id: string, executed: boolean, ticket?: number) =>
    req<{ command: Command }>('POST', `/commands/${q(client_id)}/resolve`, { executed, ticket }, true),
  bulk: (body: BulkBody) => req<{ run: BulkRun; created: boolean }>('POST', '/bulk', body, true),
  getBulk: (bulkId: string) => req<BulkRun>('GET', `/bulk/${q(bulkId)}`),
  positions: (id: string) => req<Position[]>('GET', `/positions?account_id=${q(id)}`),
  orders: (id: string) => req<PendingOrder[]>('GET', `/orders?account_id=${q(id)}`),
  accountSnapshot: (id: string) => req<AccountSnap>('GET', `/account-snapshot?account_id=${q(id)}`),
  history: (id: string, from: number, to: number) =>
    req<{ offset_known: boolean; deals: Deal[] }>('GET', `/history?account_id=${q(id)}&from=${from}&to=${to}`),
  tradeSettings: (id: string) => req<TradeSettings>('GET', `/trade-settings/${q(id)}`),
  putTradeSettings: (id: string, v: Partial<TradeSettings>) => req<TradeSettings>('PUT', `/trade-settings/${q(id)}`, v, true),
  // ---- bot (Tahap 6) ----
  bots: {
    list: () => req<BotListing>('GET', '/bots'),
    create: (b: { strategy: string; account_id: string; symbol: string; tf: string; params?: Record<string, any>; limits?: Partial<BotLimits> }) =>
      req<{ bot: BotRow }>('POST', '/bots', b, true),
    update: (id: string, b: { params?: Record<string, any>; limits?: Partial<BotLimits> }) =>
      req<{ bot: BotRow }>('PUT', `/bots/${q(id)}`, b, true),
    remove: (id: string) => req<{ deleted: boolean }>('DELETE', `/bots/${q(id)}`, undefined, true),
    start: (id: string) => req<{ bot: BotRow }>('POST', `/bots/${q(id)}/start`, {}, true),
    pause: (id: string) => req<{ bot: BotRow }>('POST', `/bots/${q(id)}/pause`, {}, true),
    allowReal: (id: string, enable: boolean, confirmId?: string) =>
      req<{ bot: BotRow }>('PUT', `/bots/${q(id)}/allow-real`, { enable, confirm_id: confirmId }, true),
    unblock: (id: string) => req<{ bot: BotRow }>('POST', `/bots/${q(id)}/unblock`, {}, true),
    events: (id: string, limit = 50) => req<{ events: BotEvent[] }>('GET', `/bots/${q(id)}/events?limit=${limit}`),
    preview: (b: { strategy: string; account_id: string; symbol: string; tf: string; params: Record<string, any> }) =>
      req<BotPreview>('POST', '/bots/preview', b, true),
    kill: () => req<{ killed: boolean }>('GET', '/bots/kill'),
    setKill: (killed: boolean) => req<{ killed: boolean }>('PUT', '/bots/kill', { killed }, true),
    closePositions: (id: string) =>
      req<{ sent: { client_id: string; ticket: number }[]; failed: { ticket: number; error: string }[] }>('POST', `/bots/${q(id)}/close-positions`, {}, true),
  },
  // ---- alert + push (Tahap 4) ----
  alerts: {
    list: (id: string) => req<{ alerts: AlertRow[]; monitored: boolean }>('GET', `/alerts?account_id=${q(id)}`),
    create: (b: { id: string; account_id: string; symbol: string; cond: AlertCond; message: string; price?: number | null
                  kind?: AlertKind; ref?: Record<string, unknown> }) =>
      req<{ alert: AlertRow; created: boolean }>('POST', '/alerts', b, true),
    update: (id: string, b: { version: number; price?: number; cond?: AlertCond; message?: string; reactivate?: boolean; ref?: Record<string, unknown> }) =>
      req<{ alert: AlertRow }>('PUT', `/alerts/${q(id)}`, b, true),
    remove: (accountId: string, id: string) =>
      req<{ deleted: boolean }>('DELETE', `/alerts/${q(id)}?account_id=${q(accountId)}`, undefined, true),
  },
  push: {
    key: () => req<{ public_key: string }>('GET', '/push/key'),
    subscribe: (b: PushSubscriptionBody) => req<{ ok: boolean; count: number }>('POST', '/push/subscriptions', b, true),
    unsubscribe: (endpoint: string) => req<{ deleted: boolean }>('DELETE', '/push/subscriptions', { endpoint }, true),
    test: () => req<{ sent_to: number }>('POST', '/push/test', {}, true),
  },
  // ---- sesi replay (Tahap 4) ----
  saveReplaySession: (s: ReplaySessionBody, keepalive = false) =>
    req<ReplaySessionRow>('POST', '/replay-sessions', s, true, keepalive),
  replaySessions: (id: string, limit = 50) => req<ReplaySessionRow[]>('GET', `/replay-sessions?account_id=${q(id)}&limit=${limit}`),
  replaySession: (sid: string) => req<ReplaySessionRow>('GET', `/replay-sessions/${q(sid)}`),
  deleteReplaySession: (id: string, sid: string) =>
    req<{ deleted: boolean }>('DELETE', `/replay-sessions/${q(sid)}?account_id=${q(id)}`, undefined, true),
  // ---- gambar chart (Tahap 3) ----
  drawings: (id: string, symbol: string) =>
    req<{ symbol_key: string; offset_known: boolean; drawings: ServerDrawing[] }>('GET', `/drawings?account_id=${q(id)}&symbol=${q(symbol)}`),
  putDrawing: (id: string, symbol: string, d: Drawing, version: number | null, keepalive = false) =>
    req<ServerDrawing>('PUT', `/drawings/${q(d.id)}`, { ...d, account_id: id, symbol, version }, true, keepalive),
  deleteDrawing: (id: string, drawingId: string) =>
    req<{ deleted: boolean }>('DELETE', `/drawings/${q(drawingId)}?account_id=${q(id)}`, undefined, true),
  deleteAllDrawings: (id: string, symbol: string) =>
    req<{ deleted: number }>('POST', '/drawings/delete-all', { account_id: id, symbol }, true),
  // ---- template gaya gambar (Tahap 5) ----
  drawingTemplates: () => req<{ templates: DrawingTemplate[] }>('GET', '/drawing-templates'),
  putDrawingTemplate: (id: string, t: { tool: string; name: string; style: Record<string, unknown>; is_default: boolean }, version: number | null) =>
    req<DrawingTemplate>('PUT', `/drawing-templates/${q(id)}`, { ...t, version }, true),
  deleteDrawingTemplate: (id: string) => req<{ deleted: boolean }>('DELETE', `/drawing-templates/${q(id)}`, undefined, true),
  // ---- layout tersimpan (Tahap 10, T13C-1) ----
  layouts: () => req<{ layouts: LayoutMeta[] }>('GET', '/layouts'),
  layout: (id: string) => req<ServerLayout>('GET', `/layouts/${q(id)}`),
  createLayout: (id: string, name: string, doc: unknown) => req<ServerLayout>('POST', '/layouts', { id, name, doc }, true),
  putLayout: (id: string, version: number, patch: { name?: string; doc?: unknown }) =>
    req<ServerLayout>('PUT', `/layouts/${q(id)}`, { ...patch, version }, true),
  deleteLayout: (id: string) => req<{ deleted: boolean }>('DELETE', `/layouts/${q(id)}`, undefined, true),
  // ---- skrip indikator kustom / Pine (T7C-1): server hanya menyimpan ----
  customIndicators: () => req<{ scripts: CustomIndicator[] }>('GET', '/custom-indicators'),
  putCustomIndicator: (id: string, t: { name: string; source: string; engine: string; engine_version: string }, version: number | null) =>
    req<CustomIndicator>('PUT', `/custom-indicators/${q(id)}`, { ...t, version }, true),
  deleteCustomIndicator: (id: string) => req<{ deleted: boolean }>('DELETE', `/custom-indicators/${q(id)}`, undefined, true),
}

/** Kirim perintah. Bila jaringan putus sebelum ada jawaban, kirim ulang dengan client_id yang SAMA:
 *  server mengembalikan perintah yang sudah ada, jadi tidak ada order ganda. */
export async function sendCommand(client_id: string, account_id: string, kind: CommandKind, request: Record<string, unknown>,
                                  attempts = 3): Promise<Command> {
  for (let i = 1; ; i++) {
    try {
      return (await api.createCommand(client_id, account_id, kind, request)).command
    } catch (e) {
      if (!(e instanceof TypeError) || i >= attempts) throw e  // TypeError = fetch gagal di jaringan
      await new Promise((r) => setTimeout(r, 500 * i))
    }
  }
}

type Listener<T> = (v: T) => void

/** Satu koneksi WebSocket bersama; berlangganan ulang otomatis setelah koneksi pulih. */
class Live {
  private ws: WebSocket | null = null
  private subs = new Map<string, { accountId: string; symbol: string; tf: Tf | null; listeners: Set<Listener<any>> }>()
  private health = new Set<Listener<Health>>()
  private trade = new Set<Listener<TradeEvent>>()
  private resync = new Set<() => void>()
  private accountsChanged = new Set<() => void>()
  private drawingsChanged = new Set<Listener<{ account_id: string; symbol_key: string }>>()
  private journalSynced = new Set<Listener<{ account_id: string }>>()
  private layoutsChanged = new Set<Listener<{ id: string; version: number }>>()
  private alertFired = new Set<Listener<AlertFired>>()
  private alertsChanged = new Set<Listener<AlertsChanged>>()
  private everOpened = false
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
      // event selama koneksi putus tidak pernah sampai: muat ulang keadaan trading lewat REST
      if (this.everOpened) this.resync.forEach((l) => l())
      this.everOpened = true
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
    } else if (evt.type === 'account' || evt.type === 'positions' || evt.type === 'orders' || evt.type === 'command') {
      this.trade.forEach((l) => l(evt as TradeEvent))
    } else if (evt.type === 'drawings_changed') {
      this.drawingsChanged.forEach((l) => l(evt as unknown as { account_id: string; symbol_key: string }))
    } else if (evt.type === 'journal_synced') {
      this.journalSynced.forEach((l) => l(evt as unknown as { account_id: string }))
    } else if (evt.type === 'layouts_changed') {
      this.layoutsChanged.forEach((l) => l(evt as unknown as { id: string; version: number }))
    } else if (evt.type === 'alert_fired') {
      this.alertFired.forEach((l) => l(evt as unknown as AlertFired))
    } else if (evt.type === 'alerts_changed') {
      this.alertsChanged.forEach((l) => l(evt as unknown as AlertsChanged))
    } else if (evt.type === 'accounts_changed') this.accountsChanged.forEach((l) => l())
    else if (evt.type === 'resync') this.resync.forEach((l) => l())  // D7: ada event yang terbuang di server
    else if (evt.type === 'error') console.warn('Forge WS:', evt.error)
  }

  start() { this.stopped = false; this.connect() }

  stop() {
    this.stopped = true
    this.everOpened = false
    window.clearTimeout(this.reconnectTimer)
    this.ws?.close()
    this.ws = null
  }

  onHealth(l: Listener<Health>): () => void {
    this.health.add(l)
    return () => this.health.delete(l)
  }

  onTrade(l: Listener<TradeEvent>): () => void {
    this.trade.add(l)
    return () => this.trade.delete(l)
  }

  /** T7A-3: akun ditambah/dihapus (dari tab/perangkat mana pun). */
  onAccountsChanged(l: () => void): () => void {
    this.accountsChanged.add(l)
    return () => this.accountsChanged.delete(l)
  }

  onResync(l: () => void): () => void {
    this.resync.add(l)
    return () => this.resync.delete(l)
  }

  /** T4-1: alert terpicu di server (semua akun). */
  onAlertFired(l: Listener<AlertFired>): () => void {
    this.alertFired.add(l)
    return () => this.alertFired.delete(l)
  }

  onAlertsChanged(l: Listener<AlertsChanged>): () => void {
    this.alertsChanged.add(l)
    return () => this.alertsChanged.delete(l)
  }

  /** T13B-3: sinkron jurnal akun selesai (UI jurnal memuat ulang). */
  onJournalSynced(l: Listener<{ account_id: string }>): () => void {
    this.journalSynced.add(l)
    return () => this.journalSynced.delete(l)
  }

  /** T13C-1: layout dibuat/diubah/dihapus (juga oleh tab ini sendiri; klien membandingkan versi). */
  onLayoutsChanged(l: Listener<{ id: string; version: number }>): () => void {
    this.layoutsChanged.add(l)
    return () => this.layoutsChanged.delete(l)
  }

  /** D6: gambar berubah di tab/perangkat lain. */
  onDrawingsChanged(l: Listener<{ account_id: string; symbol_key: string }>): () => void {
    this.drawingsChanged.add(l)
    return () => this.drawingsChanged.delete(l)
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
