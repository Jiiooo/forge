// Strip ringkasan, kurva equity, dan kelompok (T13B-3). Satu strip per mata uang; tanpa kartu bertumpuk.
import { useState } from 'react'
import type { JournalStats } from '../api'
import { fmtMoney, fmtPct, fmtPlain, fmtR, signClass } from './format'

type CurBlock = JournalStats['currencies'][string]

export function SummaryStrip({ cur, block, mixed }: { cur: string; block: CurBlock; mixed: boolean }) {
  const s = block.summary
  const items: [string, string, string, string?][] = [
    ['Net', fmtMoney(s.net), signClass(s.net)],
    ['Win rate', fmtPct(s.win_rate), ''],
    ['PF', s.profit_factor == null ? '—' : s.profit_factor.toFixed(2), ''],
    ['Avg R', fmtR(s.avg_r), signClass(s.avg_r), `dari ${s.r_count} trade ber-R`],
    ['Expectancy', fmtMoney(s.expectancy), signClass(s.expectancy)],
    ['Max DD', s.max_drawdown ? `−${fmtPlain(s.max_drawdown)}${s.max_drawdown_pct != null ? ` (${s.max_drawdown_pct.toFixed(1)}%)` : ''}` : '—', s.max_drawdown ? 'down' : ''],
  ]
  return (
    <section className="jr-strip" aria-label={`Ringkasan ${cur || 'akun'}`} data-testid="jr-strip">
      {mixed && <div className="jr-cur">{cur || 'Mata uang tidak diketahui'} · {s.count} trade</div>}
      <div className="jr-figs">
        {items.map(([label, val, cls, sub]) => (
          <div key={label} className="jr-fig">
            <span className="jr-fig-l">{label}</span>
            <b className={`jr-fig-v ${cls}`}>{val}</b>
            {sub && <span className="jr-fig-s">{sub}</span>}
          </div>
        ))}
      </div>
    </section>
  )
}

export function EquityCurve({ points, height }: { points: [number, number][]; height: number }) {
  if (points.length < 2) return <div className="jr-eq jr-eq--empty" style={{ height }}>Kurva equity butuh minimal 2 trade</div>
  const W = 800
  const ys = points.map((p) => p[1])
  const lo = Math.min(0, ...ys), hi = Math.max(0, ...ys)
  const span = hi - lo || 1
  const x = (i: number) => (i / (points.length - 1)) * W
  const y = (v: number) => height - 6 - ((v - lo) / span) * (height - 12)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ')
  const last = ys[ys.length - 1]
  return (
    <svg className="jr-eq" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label="Kurva equity">
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--border)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke={last >= 0 ? 'var(--up)' : 'var(--down)'} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

const WEEKDAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']
const SESSION_NAME: Record<string, string> = { asia: 'Asia', london: 'London', newyork: 'New York' }
type GroupTab = 'symbol' | 'hour' | 'weekday' | 'session'
const TABS: [GroupTab, string][] = [['symbol', 'Simbol'], ['hour', 'Jam'], ['weekday', 'Hari'], ['session', 'Sesi']]

export function Groups({ block, sessions, tz }: { block: CurBlock; sessions: JournalStats['sessions']; tz: string }) {
  const [tab, setTab] = useState<GroupTab>('symbol')
  const rows = block.groups[tab]
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.net)))
  const label = (k: string | number) =>
    tab === 'hour' ? `${String(k).padStart(2, '0')}:00` : tab === 'weekday' ? WEEKDAYS[Number(k)] ?? String(k) : tab === 'session' ? SESSION_NAME[String(k)] ?? String(k) : String(k)
  return (
    <section className="jr-groups">
      <div className="seg-ctl" role="tablist" aria-label="Kelompok">
        {TABS.map(([id, name]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{name}</button>
        ))}
      </div>
      {tab === 'session' && (
        <div className="jr-note-s">
          Sesi (jam UTC, tumpang tindih dihitung di keduanya): {Object.entries(sessions).map(([k, [a, b]]) => `${SESSION_NAME[k] ?? k} ${String(a).padStart(2, '0')}–${String(b).padStart(2, '0')}`).join(' · ')}
        </div>
      )}
      {(tab === 'hour' || tab === 'weekday') && <div className="jr-note-s">Menurut waktu buka, zona {tz}</div>}
      {rows.length === 0 ? <div className="jr-note-s">Tidak ada data</div> : (
        <table className="jr-table jr-gtable">
          <thead><tr><th>{TABS.find((t) => t[0] === tab)![1]}</th><th className="num">Trade</th><th className="num">Win</th><th className="num">Net</th><th className="num">Avg R</th><th aria-hidden /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.key)}>
                <td>{label(r.key)}</td><td className="num">{r.count}</td><td className="num">{fmtPct(r.win_rate)}</td>
                <td className={`num ${signClass(r.net)}`}>{fmtMoney(r.net)}</td><td className="num">{fmtR(r.avg_r)}</td>
                <td className="jr-bar-cell"><span className={`jr-bar ${r.net >= 0 ? 'up' : 'down'}`} style={{ width: `${Math.max(2, (Math.abs(r.net) / maxAbs) * 100)}%` }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
