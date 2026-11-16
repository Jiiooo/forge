// Halaman Jurnal (T13B-3): hanya membaca data jurnal lokal. Tidak ada komponen/jalur order di sini.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Download } from 'lucide-react'
import { api, ApiError, live, type Account, type Health, type JournalStats, type JournalSyncStatus, type JournalTrade } from '../api'
import { Button, IconButton } from '../components/Button'
import { DEFAULT_FILTER, PERIOD_LABEL, deviceTz, loadFilter, saveFilter, toApiFilter, type JournalFilterState, type Period } from './filters'
import { EquityCurve, Groups, SummaryStrip } from './Summary'
import { DisciplineBadges, TradeDetail } from './TradeDetail'
import { fmtClock, fmtMoney, fmtR, fmtTime, signClass } from './format'
import './journal.css'

function useNarrow(): boolean {
  const [n, setN] = useState(() => window.innerWidth < 768)
  useEffect(() => {
    const on = () => setN(window.innerWidth < 768)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return n
}

const tradeKey = (t: Pick<JournalTrade, 'account_id' | 'position_id' | 'seq'>) => `${t.account_id}|${t.position_id}|${t.seq}`
const SOURCE_LABEL: Record<string, string> = { manual: 'manual', bot: 'bot', lain: 'lain' }
const srcOf = (s: string | null) => (s ? SOURCE_LABEL[s.split(':')[0]] ?? s : '—')

export function JournalPage({ accounts, health, onClose, onOpenChart, onReplayTrade }: {
  accounts: Account[]; health: Record<string, Health>
  onClose: () => void; onOpenChart: (t: JournalTrade) => void
  onReplayTrade?: (t: JournalTrade) => void
}) {
  const [filter, setFilter] = useState<JournalFilterState>(loadFilter)
  const [stats, setStats] = useState<JournalStats | null>(null)
  const [trades, setTrades] = useState<JournalTrade[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sync, setSync] = useState<JournalSyncStatus[]>([])
  const [syncMsg, setSyncMsg] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const narrow = useNarrow()
  const tz = useMemo(deviceTz, [])
  const seq = useRef(0)

  const apiFilter = useMemo(() => toApiFilter(filter), [filter, reload])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { saveFilter(filter) }, [filter])
  const set = (p: Partial<JournalFilterState>) => setFilter((f) => ({ ...f, ...p }))

  useEffect(() => {
    const my = ++seq.current
    setLoading(true); setError('')
    Promise.all([api.journal.stats(apiFilter, tz), api.journal.trades(apiFilter, 0)]).then(([s, t]) => {
      if (my !== seq.current) return
      setStats(s); setTrades(t.trades); setNext(t.next_cursor); setLoading(false)
    }, (e: Error) => { if (my === seq.current) { setError(e.message); setLoading(false) } })
  }, [apiFilter, tz])

  const loadSync = useCallback(() => { api.journal.syncStatus().then((r) => setSync(r.accounts), () => {}) }, [])
  useEffect(() => { loadSync() }, [loadSync])
  const syncing = sync.some((s) => !s.initial_done && !s.error)
  useEffect(() => {   // sinkron pertama: polling progres sampai selesai
    if (!syncing) return
    const t = window.setInterval(loadSync, 3000)
    return () => window.clearInterval(t)
  }, [syncing, loadSync])
  useEffect(() => live.onJournalSynced(() => { loadSync(); setReload((n) => n + 1) }), [loadSync])

  const loadMore = async () => {
    if (next === null) return
    try {
      const r = await api.journal.trades(apiFilter, next)
      setTrades((p) => [...p, ...r.trades]); setNext(r.next_cursor)
    } catch (e) { setError((e as Error).message) }
  }
  const retrySync = async () => {
    setSyncMsg('')
    for (const s of sync.filter((x) => x.error)) {
      try { await api.journal.syncNow(s.account_id) }
      catch (e) { setSyncMsg(e instanceof ApiError && e.status === 429 ? `Tunggu sebentar: ${e.message}` : (e as Error).message) }
    }
    loadSync(); setReload((n) => n + 1)
  }

  const accName = (id: string) => { const a = accounts.find((x) => x.id === id); return a ? `${a.broker} ${a.login}` : id }
  const accShort = (id: string) => { const a = accounts.find((x) => x.id === id); return a ? String(a.login).slice(-4) : id }
  const sel = trades.find((t) => tradeKey(t) === selected) ?? null
  const patchTrade = (t: JournalTrade, p: Partial<JournalTrade>) => setTrades((all) => all.map((x) => (tradeKey(x) === tradeKey(t) ? { ...x, ...p } : x)))
  const tagSuggestions = useMemo(() => [...new Set(trades.flatMap((t) => t.tags))].sort(), [trades])

  const curs = stats ? Object.entries(stats.currencies) : []
  const mixed = curs.length > 1
  const empty = !loading && !error && trades.length === 0
  const errored = sync.filter((s) => s.error)
  const firstSync = sync.filter((s) => !s.initial_done && !s.error)
  const down = sync.filter((s) => { const h = health[s.account_id]?.state; return h && h !== 'HEALTHY' && h !== 'DEGRADED' })

  return (
    <div className="jr-page" role="region" aria-label="Jurnal">
      <header className="jr-top">
        <IconButton aria-label="Kembali ke chart" icon={<ArrowLeft size={16} aria-hidden />} onClick={onClose} />
        <h2>Jurnal</h2>
        <span className="grow" />
        <a className="btn btn--secondary btn--sm" href={api.journal.exportUrl(apiFilter)} download="jurnal.csv"><Download size={14} aria-hidden /> CSV</a>
      </header>

      <div className="jr-filter" role="group" aria-label="Filter jurnal">
        <div className="jr-accs" role="group" aria-label="Akun">
          <button className={`chip chip--btn${filter.accounts.length === 0 ? ' on' : ''}`} aria-pressed={filter.accounts.length === 0} onClick={() => set({ accounts: [] })}>Semua akun</button>
          {accounts.map((a) => {
            const on = filter.accounts.includes(a.id)
            return (
              <button key={a.id} className={`chip chip--btn${on ? ' on' : ''}`} aria-pressed={on}
                      onClick={() => set({ accounts: on ? filter.accounts.filter((x) => x !== a.id) : [...filter.accounts, a.id] })}>
                {a.broker} {String(a.login).slice(-4)}
              </button>
            )
          })}
        </div>
        <label>Periode
          <select aria-label="Periode" value={filter.period} onChange={(e) => set({ period: e.target.value as Period })}>
            {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </select>
        </label>
        {filter.period === 'custom' && (
          <>
            <input type="date" aria-label="Dari tanggal" value={filter.customFrom} onChange={(e) => set({ customFrom: e.target.value })} />
            <input type="date" aria-label="Sampai tanggal" value={filter.customTo} onChange={(e) => set({ customTo: e.target.value })} />
          </>
        )}
        <label>Simbol <input aria-label="Simbol" value={filter.symbol} placeholder="semua" onChange={(e) => set({ symbol: e.target.value })} /></label>
        <label>Sumber
          <select aria-label="Sumber" value={filter.source} onChange={(e) => set({ source: e.target.value as JournalFilterState['source'] })}>
            <option value="">Semua</option><option value="manual">Manual</option><option value="bot">Bot</option><option value="lain">Lain</option>
          </select>
        </label>
        <label>Tag <input aria-label="Tag" value={filter.tag} placeholder="semua" onChange={(e) => set({ tag: e.target.value })} /></label>
        <label><input type="checkbox" aria-label="Hanya SL dilebarkan" checked={!!filter.slWidened} onChange={(e) => set({ slWidened: e.target.checked })} /> SL dilebarkan</label>
        <label><input type="checkbox" aria-label="Hanya SL ke impas" checked={!!filter.slToBe} onChange={(e) => set({ slToBe: e.target.checked })} /> SL ke impas</label>
      </div>

      {errored.length > 0 && (
        <div className="jr-banner warn" role="alert">
          Sinkron jurnal gagal: {errored.map((s) => `${accName(s.account_id)} (${s.error})`).join('; ')}
          <Button size="sm" variant="secondary" onClick={() => void retrySync()}>Coba lagi</Button>
          {syncMsg && <span> {syncMsg}</span>}
        </div>
      )}
      {(firstSync.length > 0 || down.length > 0) && (
        <div className="jr-sync" aria-label="Status sinkron">
          {firstSync.map((s) => (
            <div key={s.account_id} className="jr-sync-row">
              <span>Sinkron pertama {accName(s.account_id)}</span>
              <div className="jr-prog" role="progressbar" aria-label={`Sinkron ${accName(s.account_id)}`} aria-valuenow={s.progress_pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${s.progress_pct}%` }} /></div>
              <span>{s.progress_pct}%</span>
            </div>
          ))}
          {down.map((s) => (
            <span key={s.account_id} className="chip chip--muted">{accName(s.account_id)} · terakhir sinkron {s.last_ms ? fmtClock(s.last_ms) : '—'}</span>
          ))}
        </div>
      )}
      {error && <div className="jr-banner warn" role="alert">{error}</div>}

      {empty ? (
        <div className="jr-empty">
          <p>Belum ada trade tertutup di periode ini</p>
          <Button variant="secondary" onClick={() => set({ period: filter.period === 'year' ? DEFAULT_FILTER.period : 'year' })}>Ubah periode</Button>
        </div>
      ) : (
        <div className={`jr-main${sel ? ' has-detail' : ''}`}>
          <div className="jr-left">
            {stats?.discipline && (
              <div className="jr-note-s" data-testid="jr-discipline">
                Tanda disiplin: SL dilebarkan {stats.discipline.sl_widened} trade · SL ke impas {stats.discipline.sl_to_be} trade
              </div>
            )}
            {curs.map(([cur, block]) => <SummaryStrip key={cur} cur={cur} block={block} mixed={mixed} />)}
            {curs.map(([cur, block]) => (
              <div key={cur} className="jr-eqwrap">
                {mixed && <div className="jr-cur">Equity {cur || '—'}</div>}
                <EquityCurve points={block.summary.equity as unknown as [number, number][]} height={narrow ? 140 : 200} />
              </div>
            ))}
            {curs[0] && <Groups block={curs[0][1]} sessions={stats!.sessions} tz={stats!.tz} />}
            {mixed && <div className="jr-note-s">Kelompok menampilkan mata uang pertama ({curs[0][0] || '—'}); mata uang tidak dijumlahkan.</div>}

            <h3 className="jr-h">Trade</h3>
            {narrow ? (
              <ul className="jr-list" aria-label="Daftar trade">
                {trades.map((t) => (
                  <li key={tradeKey(t)}>
                    <button className={tradeKey(t) === selected ? 'on' : ''} onClick={() => setSelected(tradeKey(t))}>
                      <span className="jr-l1"><b>{t.symbol} {t.side === 'buy' ? '▲' : '▼'}<DisciplineBadges t={t} /></b><span className={signClass(t.net)}>{fmtMoney(t.net, t.currency)}</span></span>
                      <span className="jr-l2"><span>{fmtTime(t.close_ms ?? t.open_ms)}</span><span title={t.r_multiple == null ? 'Tanpa SL awal' : undefined}>{fmtR(t.r_multiple)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <table className="jr-table" aria-label="Tabel trade">
                <thead><tr><th>Tutup</th><th>Akun</th><th>Simbol</th><th>Sisi</th><th className="num">Vol</th><th className="num">Net</th><th className="num">R</th><th>Sumber</th><th>Tag</th></tr></thead>
                <tbody>
                  {trades.map((t) => (
                    <tr key={tradeKey(t)} className={tradeKey(t) === selected ? 'on' : ''} onClick={() => setSelected(tradeKey(t))} tabIndex={0}
                        onKeyDown={(e) => { if (e.key === 'Enter') setSelected(tradeKey(t)) }}>
                      <td>{t.status === 'closed' ? fmtTime(t.close_ms) : 'terbuka'}</td><td>{accShort(t.account_id)}</td><td>{t.symbol}<DisciplineBadges t={t} /></td>
                      <td>{t.side === 'buy' ? 'Buy' : t.side === 'sell' ? 'Sell' : t.side}</td><td className="num">{t.volume}</td>
                      <td className={`num ${signClass(t.net)}`}>{fmtMoney(t.net)}</td>
                      <td className="num" title={t.r_multiple == null ? 'Tanpa SL awal' : undefined}>{fmtR(t.r_multiple)}</td>
                      <td>{srcOf(t.source)}</td><td>{t.tags.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {next !== null && <Button variant="secondary" onClick={() => void loadMore()}>Muat lagi</Button>}
          </div>
          {sel && (
            <div className={narrow ? 'jr-sheet' : 'jr-side'}>
              <TradeDetail trade={sel} accountName={accName(sel.account_id)} tagSuggestions={tagSuggestions}
                           onClose={() => setSelected(null)} onChanged={(p) => patchTrade(sel, p)} onOpenChart={onOpenChart}
                           onReplayTrade={onReplayTrade} replayDisabled={accounts.some((a) => a.id === sel.account_id) ? undefined : 'Akun tidak aktif'} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
