import { useEffect, useState } from 'react'
import { api, live, type Quote } from '../api'

interface Row { bid?: number; dir?: 'up' | 'down'; tick: number; dayOpen?: number }

interface Props {
  accountId: string
  symbols: string[]
  display: (broker: string) => string
  digits: (broker: string) => number
  available: string[]
  active: string
  onSelect: (broker: string) => void
  onChange: (symbols: string[]) => void
}

export function Watchlist({ accountId, symbols, display, digits, available, active, onSelect, onChange }: Props) {
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [adding, setAdding] = useState('')

  useEffect(() => {
    setRows({})
    const unsubs = symbols.map((sym) => {
      // harga pembukaan hari dari bar D1 terakhir, untuk Chg%
      api.candles(accountId, sym, 'D1', 1).then((r) => {
        const o = r.bars.at(-1)?.o
        if (o) setRows((prev) => ({ ...prev, [sym]: { ...(prev[sym] ?? { tick: 0 }), dayOpen: o } }))
      }, () => {})
      return live.subscribeQuotes(accountId, sym, (q: Quote) => {
        setRows((prev) => {
          const old = prev[sym] ?? { tick: 0 }
          const dir = old.bid === undefined || q.bid === old.bid ? old.dir : q.bid > old.bid ? 'up' : 'down'
          return { ...prev, [sym]: { ...old, bid: q.bid, dir, tick: old.tick + 1 } }
        })
      })
    })
    return () => unsubs.forEach((u) => u())
  }, [accountId, symbols.join('|')])

  const add = () => {
    if (adding && available.includes(adding) && !symbols.includes(adding)) onChange([...symbols, adding])
    setAdding('')
  }

  return (
    <aside className="watch" aria-label="Watchlist">
      <div className="watch-head"><span>Simbol</span><span>Bid</span><span>Chg%</span></div>
      <div className="watch-body">
        {symbols.map((sym) => {
          const r = rows[sym]
          const chg = r?.bid !== undefined && r.dayOpen ? ((r.bid - r.dayOpen) / r.dayOpen) * 100 : undefined
          return (
            <div key={sym} className={`watch-row ${sym === active ? 'on' : ''}`} onClick={() => onSelect(sym)} data-testid={`row-${sym}`}>
              <b title={sym}>{display(sym)}</b>
              <span key={r?.tick} className={`px ${r?.dir === 'up' ? 'flash-up' : r?.dir === 'down' ? 'flash-down' : ''}`}>
                {r?.bid !== undefined ? r.bid.toFixed(digits(sym)) : '…'}
              </span>
              <span className={chg === undefined ? 'muted' : chg >= 0 ? 'up' : 'down'}>
                {chg === undefined ? '—' : `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`}
              </span>
              <button className="rm" title="Hapus dari watchlist" aria-label={`Hapus ${sym}`}
                      onClick={(e) => { e.stopPropagation(); onChange(symbols.filter((s) => s !== sym)) }}>✕</button>
            </div>
          )
        })}
      </div>
      <div className="watch-add">
        <input list={`avail-${accountId}`} placeholder="Tambah simbol…" value={adding}
               onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="Tambah simbol" />
        <datalist id={`avail-${accountId}`}>{available.map((s) => <option key={s} value={s} />)}</datalist>
        <button onClick={add}>＋</button>
      </div>
    </aside>
  )
}
