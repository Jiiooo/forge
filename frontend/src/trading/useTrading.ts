import { useCallback, useEffect, useState } from 'react'
import { api, live, type AccountSnap, type Command, type PendingOrder, type Position } from '../api'

export interface TradingState {
  account: AccountSnap | null
  positions: Position[]
  orders: PendingOrder[]
  commands: Command[]
}

const EMPTY: TradingState = { account: null, positions: [], orders: [], commands: [] }

/** Keadaan trading satu akun: dimuat lewat REST, diperbarui dari WS, dimuat ulang saat `resync` atau WS tersambung lagi (D7). */
export function useTrading(accountId: string): [TradingState, () => void] {
  const [state, setState] = useState<TradingState>(EMPTY)

  const reload = useCallback(() => {
    if (!accountId) return
    api.positions(accountId).then((positions) => setState((s) => ({ ...s, positions })), () => {})
    api.orders(accountId).then((orders) => setState((s) => ({ ...s, orders })), () => {})
    api.commands(accountId).then((commands) => setState((s) => ({ ...s, commands })), () => {})
    api.accountSnapshot(accountId).then((account) => setState((s) => ({ ...s, account })), () => {})
  }, [accountId])

  useEffect(() => {
    setState(EMPTY)
    reload()
    const offTrade = live.onTrade((e) => {
      if (e.account_id !== accountId) return
      setState((s) => {
        if (e.type === 'positions') return { ...s, positions: e.items }
        if (e.type === 'orders') return { ...s, orders: e.items }
        if (e.type === 'account') return { ...s, account: e }
        return { ...s, commands: upsert(s.commands, e.command) }
      })
    })
    const offResync = live.onResync(reload)
    return () => { offTrade(); offResync() }
  }, [accountId, reload])

  return [state, reload]
}

export function upsert(list: Command[], c: Command): Command[] {
  const i = list.findIndex((x) => x.client_id === c.client_id)
  if (i < 0) return [c, ...list].sort((a, b) => b.created_at - a.created_at)
  const next = list.slice()
  next[i] = c
  return next
}

/** Perintah yang masih berjalan atau belum pasti untuk simbol ini: kirim order baru dinonaktifkan (desain). */
export function blockingCommand(commands: Command[], symbol: string): Command | undefined {
  return commands.find((c) => ['QUEUED', 'SENDING', 'UNKNOWN'].includes(c.status) && c.request.symbol === symbol)
}
