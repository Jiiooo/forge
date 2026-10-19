// Menghubungkan ReplayController ke satu chart (Tahap 4 T3). Tanpa impor sendCommand: replay tidak pernah mengirim order.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KLineData } from 'klinecharts'
import { api, type Tf } from '../api'
import { ReplayController, type FetchBars, type ReplayState, type RBar } from './controller'

export type ReplayMode = 'off' | 'pick' | 'play'

/** Sumber data yang diberikan ke LiveChart saat replay aktif. */
export interface ReplaySource {
  resetKey: number                                        // naik tiap data berubah total → chart memuat ulang
  bars: (tf: Tf) => KLineData[]
  bind: (push: ((k: KLineData) => void) | null) => void  // chart mendaftarkan fungsi untuk menerima bar langkah maju
}

export interface ReplayApi {
  mode: ReplayMode
  state: ReplayState
  source: ReplaySource | undefined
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
}

const realTimer = { set: (fn: () => void, ms: number) => window.setInterval(fn, ms), clear: (id: unknown) => window.clearInterval(id as number) }
const toK = (b: RBar): KLineData => ({ timestamp: b.timestamp, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume })

export function useReplay(accountId: string, symbol: string, tf: Tf): ReplayApi {
  const [picking, setPicking] = useState(false)
  const [, setTick] = useState(0)
  const [resetKey, setResetKey] = useState(0)
  const push = useRef<((k: KLineData) => void) | null>(null)
  const tfRef = useRef(tf)
  tfRef.current = tf
  const ctxRef = useRef({ accountId, symbol })
  ctxRef.current = { accountId, symbol }

  const ctl = useMemo(() => {
    const fetchBars: FetchBars = async (t, limit, to) => {
      const { accountId: a, symbol: s } = ctxRef.current
      const r = await api.candles(a, s, t, limit, to)
      return r.bars.map((b) => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }))
    }
    return new ReplayController(fetchBars, realTimer)
  }, [])

  useEffect(() => ctl.subscribe((kind) => {
    if (kind === 'append') {
      const lb = ctl.lastBar(tfRef.current)
      if (lb) push.current?.(toK(lb))
    } else if (kind === 'reset') setResetKey((k) => k + 1)
    setTick((n) => n + 1)
  }), [ctl])

  // Ganti simbol/akun → keluar replay. Ganti TF: TF lebih kecil dari TF dasar memuat ulang data sampai waktu kursor.
  useEffect(() => { ctl.stop(); setPicking(false) }, [ctl, accountId, symbol])
  useEffect(() => {
    if (ctl.active && !ctl.canServe(tf)) void ctl.rebase(tf)
  }, [ctl, tf])
  useEffect(() => () => ctl.stop(), [ctl])

  const source = useMemo<ReplaySource | undefined>(() => (ctl.active ? {
    resetKey,
    bars: (t) => ctl.visibleBars(t).map(toK),
    bind: (fn) => { push.current = fn },
  } : undefined), [ctl, resetKey, ctl.active])   // eslint-disable-line react-hooks/exhaustive-deps

  const startAt = useCallback((ts: number) => { setPicking(false); void ctl.start(tfRef.current, ts) }, [ctl])
  const exit = useCallback(() => { setPicking(false); ctl.stop() }, [ctl])
  const mode: ReplayMode = picking ? 'pick' : ctl.active ? 'play' : 'off'

  return {
    mode, state: ctl.state, source,
    startPick: () => { if (!ctl.active) setPicking(true) },
    cancelPick: () => setPicking(false),
    pickBar: startAt,
    jumpTo: (ts) => { if (ctl.active) void ctl.seekTime(ts); else startAt(ts) },
    repick: () => { ctl.pause(); setPicking(true) },
    exit,
    toggle: () => { if (ctl.active || picking) exit(); else setPicking(true) },
    step: (dir) => { ctl.pause(); ctl.step(dir) },
    togglePlay: () => { if (ctl.playing) ctl.pause(); else ctl.play() },
    setSpeed: (v) => ctl.setSpeed(v),
  }
}
