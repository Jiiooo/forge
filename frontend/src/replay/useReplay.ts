// Menghubungkan ReplayController dan simulasi trading ke satu chart (Tahap 4). Tidak ada jalur ke perintah nyata
// (dijaga safety.test.ts): posisi hanya hidup di memori browser lalu dicatat sebagai sesi replay.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KLineData } from 'klinecharts'
import { api, type Tf } from '../api'
import { ReplayController, type FetchBars, type ReplayState, type RBar } from './controller'
import { Sim, type SimSide, type SimSpec, type Summary } from './sim'

export type ReplayMode = 'off' | 'pick' | 'play'

/** Sumber data yang diberikan ke LiveChart saat replay aktif. */
export interface ReplaySource {
  resetKey: number                                        // naik tiap data berubah total → chart memuat ulang
  bars: (tf: Tf) => KLineData[]
  bind: (push: ((k: KLineData) => void) | null) => void  // chart mendaftarkan fungsi untuk menerima bar langkah maju
}

export interface SimPosView { id: string; side: SimSide; lot: number; open: number; sl?: number; tp?: number; pl: number }
export interface SimView {
  ready: boolean            // spesifikasi simbol sudah dimuat
  spec: SimSpec | null
  currency: string
  positions: SimPosView[]
  floating: number
  summary: Summary
  hasOpen: boolean
  message: string
}

export interface ReplayApi {
  mode: ReplayMode
  state: ReplayState
  source: ReplaySource | undefined
  sim: SimView
  notice: string
  savedCount: number
  offsetMs?: number         // jam broker − UTC (ms), untuk menyejajarkan penanda dengan candle
  clearNotice: () => void
  startPick: () => void
  cancelPick: () => void
  pickBar: (timestamp: number) => void
  jumpTo: (timestamp: number) => void
  repick: () => void
  exit: () => void
  toggle: () => void
  step: (dir: 1 | -1) => void
  togglePlay: () => void
  setSpeed: (v: number) => void
  trade: (side: SimSide, lot: number, sl?: number, tp?: number) => string | null
  closePos: (id: string) => void
  flat: () => void
}

interface Session { id: string; accountId: string; symbol: string; tf: Tf; startMs: number; spec: SimSpec | null; currency: string }

const realTimer = { set: (fn: () => void, ms: number) => window.setInterval(fn, ms), clear: (id: unknown) => window.clearInterval(id as number) }
const toK = (b: RBar): KLineData => ({ timestamp: b.timestamp, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`)
const EMPTY_SUMMARY: Summary = { n: 0, result: 0, winRate: null, profitFactor: null, maxDrawdown: 0 }
export const fmtMoney = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`

export function useReplay(accountId: string, symbol: string, tf: Tf): ReplayApi {
  const [picking, setPicking] = useState(false)
  const [, setTick] = useState(0)
  const [resetKey, setResetKey] = useState(0)
  const [notice, setNotice] = useState('')
  const [simMsg, setSimMsg] = useState('')
  const [savedCount, setSavedCount] = useState(0)
  const push = useRef<((k: KLineData) => void) | null>(null)
  const tfRef = useRef(tf)
  tfRef.current = tf
  const ctxRef = useRef({ accountId, symbol })
  ctxRef.current = { accountId, symbol }
  const simRef = useRef<Sim | null>(null)
  const sessRef = useRef<Session | null>(null)
  const bump = useCallback(() => setTick((n) => n + 1), [])

  const ctlRef = useRef<ReplayController>(null as unknown as ReplayController)
  const ctl = useMemo(() => {
    const fetchBars: FetchBars = async (t, limit, to) => {
      const { accountId: a, symbol: s } = ctxRef.current
      const r = await api.candles(a, s, t, limit, to)
      if (typeof r.offset_s === 'number') ctlRef.current.offsetMs = r.offset_s * 1000
      return r.bars.map((b) => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }))
    }
    const c = new ReplayController(fetchBars, realTimer)
    ctlRef.current = c
    return c
  }, [])

  // ---------- sesi simulasi ----------
  const flatNow = useCallback((reason = '') => {
    const sim = simRef.current, bar = ctl.baseBar
    if (sim?.hasOpen && bar) {
      const n = sim.flat(bar).length
      if (reason && n) setSimMsg(`${n} posisi simulasi ditutup (Flat) ${reason}`)
      bump()
    }
  }, [ctl, bump])

  const finishSession = useCallback((keepalive = false) => {
    const sess = sessRef.current, sim = simRef.current
    sessRef.current = null; simRef.current = null
    if (!sess || !sim) return
    const bar = ctl.baseBar
    if (bar && sim.hasOpen) sim.flat(bar)
    const trades = sim.trades
    setSimMsg('')
    if (!trades.length) return
    const sm = sim.summary()
    const end = Math.max(sess.startMs, trades[trades.length - 1].t_close, ctl.cursorTime ?? 0)
    const body = {
      id: sess.id, account_id: sess.accountId, symbol: sess.symbol, tf: sess.tf, start_ms: sess.startMs, end_ms: end,
      trades: trades as unknown as Record<string, unknown>[], result: sm.result, win_rate: sm.winRate,
      summary: { n: sm.n, profit_factor: sm.profitFactor, max_drawdown: sm.maxDrawdown, currency: sess.currency },
    }
    const text = `Sesi replay selesai: ${sm.n} transaksi, hasil ${fmtMoney(sm.result)} ${sess.currency}`.trim()
    api.saveReplaySession(body, keepalive).then(
      () => { setNotice(`${text} (dicatat di Jurnal)`); setSavedCount((n) => n + 1) },
      (e: Error) => setNotice(`Sesi replay tidak tersimpan: ${e.message}`))
  }, [ctl])

  const beginSession = useCallback((startMs: number) => {
    if (sessRef.current) return
    const { accountId: a, symbol: s } = ctxRef.current
    const sess: Session = { id: uuid(), accountId: a, symbol: s, tf: tfRef.current, startMs, spec: null, currency: '' }
    sessRef.current = sess
    simRef.current = null
    Promise.all([api.symbolInfo(a, s), api.accountSnapshot(a).catch(() => null)]).then(([info, snap]) => {
      if (sessRef.current !== sess) return
      const spec: SimSpec = {
        tickValue: info.trade_tick_value ?? 0, tickSize: info.trade_tick_size ?? 0, spread: Math.max(0, info.ask - info.bid),
        volumeMin: info.volume_min, volumeMax: info.volume_max, volumeStep: info.volume_step, digits: info.digits,
      }
      sess.spec = spec
      sess.currency = snap?.currency ?? ''
      simRef.current = spec.tickSize > 0 && spec.tickValue > 0 ? new Sim(spec) : null
      if (!simRef.current) setSimMsg('Spesifikasi tick simbol tidak tersedia: simulasi trading nonaktif')
      bump()
    }, (e: Error) => { if (sessRef.current === sess) setSimMsg(`Simulasi trading nonaktif: ${e.message}`) })
  }, [bump])

  useEffect(() => ctl.subscribe((kind) => {
    if (kind === 'append') {
      const lb = ctl.lastBar(tfRef.current)
      if (lb) push.current?.(toK(lb))
      const sim = simRef.current, base = ctl.baseBar
      if (sim && base && sim.hasOpen) {
        for (const t of sim.onBar(base)) {
          setSimMsg(`${t.side.toUpperCase()} ditutup ${t.reason.toUpperCase()} @ ${t.close.toFixed(sim.spec.digits)} (${fmtMoney(t.pl)})${t.ambiguous ? ' — SL & TP di bar yang sama, dihitung SL' : ''}`)
        }
      }
    } else if (kind === 'reset') setResetKey((k) => k + 1)
    bump()
  }), [ctl, bump])

  // Ganti simbol/akun → keluar replay (posisi di-Flat, sesi disimpan). Ganti TF lebih kecil memuat ulang sampai kursor.
  useEffect(() => { finishSession(); ctl.stop(); setPicking(false) }, [ctl, accountId, symbol, finishSession])
  useEffect(() => {
    if (ctl.active && !ctl.canServe(tf)) { flatNow('sebelum ganti timeframe'); void ctl.rebase(tf) }
  }, [ctl, tf, flatNow])
  useEffect(() => {
    const onHide = () => finishSession(true)
    window.addEventListener('pagehide', onHide)
    return () => { window.removeEventListener('pagehide', onHide); finishSession(true); ctl.stop() }
  }, [ctl, finishSession])

  const source = useMemo<ReplaySource | undefined>(() => (ctl.active ? {
    resetKey,
    bars: (t) => ctl.visibleBars(t).map(toK),
    bind: (fn) => { push.current = fn },
  } : undefined), [ctl, resetKey, ctl.active])   // eslint-disable-line react-hooks/exhaustive-deps

  const startAt = useCallback((ts: number) => {
    setPicking(false)
    if (ctl.active) flatNow('sebelum pindah titik awal')
    if (!sessRef.current) beginSession(ts)
    void ctl.start(tfRef.current, ts)
  }, [ctl, flatNow, beginSession])
  const exit = useCallback(() => { setPicking(false); finishSession(); ctl.stop() }, [ctl, finishSession])
  const mode: ReplayMode = picking ? 'pick' : ctl.active ? 'play' : 'off'

  const sim = simRef.current
  const base = ctl.baseBar
  const view: SimView = {
    ready: !!sim, spec: sim?.spec ?? sessRef.current?.spec ?? null, currency: sessRef.current?.currency ?? '',
    positions: sim && base ? sim.positions.map((p) => ({ ...p, pl: sim.floating(p, base.close) })) : [],
    floating: sim && base ? sim.floatingTotal(base.close) : 0,
    summary: sim ? sim.summary() : EMPTY_SUMMARY, hasOpen: !!sim?.hasOpen, message: simMsg,
  }

  return {
    mode, state: ctl.state, source, sim: view, notice, savedCount, offsetMs: ctl.offsetMs, clearNotice: () => setNotice(''),
    startPick: () => { if (!ctl.active) setPicking(true) },
    cancelPick: () => setPicking(false),
    pickBar: startAt,
    jumpTo: (ts) => { if (ctl.active) { flatNow('sebelum lompat tanggal'); void ctl.seekTime(ts) } else startAt(ts) },
    repick: () => { ctl.pause(); setPicking(true) },
    exit,
    toggle: () => { if (ctl.active || picking) exit(); else setPicking(true) },
    step: (dir) => {
      ctl.pause()
      if (dir === -1 && simRef.current?.hasOpen) { setSimMsg('Mundur dinonaktifkan selama ada posisi terbuka — tutup posisi dulu (Flat)'); bump(); return }
      ctl.step(dir)
    },
    togglePlay: () => { if (ctl.playing) ctl.pause(); else ctl.play() },
    setSpeed: (v) => ctl.setSpeed(v),
    trade: (side, lot, sl, tp) => {
      const s = simRef.current, b = ctl.baseBar
      if (!s || !b) return 'Simulasi belum siap'
      const r = s.open(side, lot, b, sl, tp)
      setSimMsg('')
      bump()
      return 'error' in r ? r.error : null
    },
    closePos: (id) => { const s = simRef.current, b = ctl.baseBar; if (s && b) { s.close(id, b); setSimMsg(''); bump() } },
    flat: () => { const s = simRef.current, b = ctl.baseBar; if (s && b) { s.flat(b); setSimMsg(''); bump() } },
  }
}
