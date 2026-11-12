// Lapisan gambar: menghubungkan DrawingStore (server + undo) dengan overlay KLineChart.
//
//  store.list ──(sinkron)──► overlay KLineChart (id = id gambar, hanya yang terlihat di TF ini, D5)
//  overlay onDrawEnd / onPressedMoveEnd ──► store.add / store.update ──► simpan tertunda (D7)
//  WS drawings_changed (D6) / resync / WS tersambung lagi ──► GET /api/drawings → store.load
import { markOverlayRightClick } from '../chart/chartMenuLogic'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Chart, Overlay, OverlayEvent, OverlayMode } from 'klinecharts'
import { api, live, type Tf } from '../api'
import { toolById, type CursorMode } from './catalog'
import { DEFAULT_STYLE, overlayName, registerDrawingOverlays, setDrawingCount, toolOfOverlay, type DrawExtend, type DrawStyle } from './overlays'
import { DrawingStore, visibleOn, type Drawing, type Point } from './store'
import { refreshTemplates, styleForNew } from './templates'
import { setProfileSource } from './tickProfile'

export const GROUP = 'td-draw'
const MAX_POINTS = 200
export type Magnet = 'off' | 'weak' | 'strong'
const MODE: Record<Magnet, OverlayMode> = { off: 'normal', weak: 'weak_magnet', strong: 'strong_magnet' }

export interface DrawingsState {
  ready: boolean
  blockedReason: string            // D4: alasan toolbar nonaktif ('' = boleh menggambar)
  activeTool: string | null
  selected: Drawing | null
  unsaved: number
  failing: number
  canUndo: boolean
  canRedo: boolean
  count: number
  message: string
}

export interface DrawingsApi extends DrawingsState {
  list: Drawing[]
  startTool: (tool: string, style?: Partial<DrawStyle>) => void   // style: mis. emoji untuk alat ikon
  cancel: () => void
  finishFree: () => void           // S2: tombol "Selesai" untuk path di HP
  undo: () => void
  redo: () => void
  update: (id: string, patch: Partial<Drawing>) => void
  remove: (id: string) => void
  removeAll: () => void
  clone: (id: string) => void
  select: (id: string | null) => void
  clearMessage: () => void
  isPending: (id: string) => boolean
  setExtra: (id: string, text: string) => void   // label sementara di gambar (Long/Short: risiko & lot), tidak disimpan
}

export interface DrawingOptions {
  cursor: CursorMode
  magnet: Magnet
  stay: boolean
  lockAll: boolean
  hidden: boolean
  style: DrawStyle                 // gaya bawaan gambar baru
}

const newId = () => crypto.randomUUID()

/** Titik overlay → titik gambar. Brush yang sangat panjang dicuplik rata ke 200 titik (batas server). */
export function toPoints(points: Overlay['points']): Point[] {
  const pts = points.filter((x) => x.timestamp != null && x.value != null).map((x) => ({ t: x.timestamp as number, p: x.value as number }))
  if (pts.length <= MAX_POINTS) return pts
  const step = (pts.length - 1) / (MAX_POINTS - 1)
  return Array.from({ length: MAX_POINTS }, (_, i) => pts[Math.round(i * step)])
}

export function useDrawings(chart: Chart | null, accountId: string, symbol: string, tf: Tf, digits: number,
                            offsetKnown: boolean, opts: DrawingOptions): DrawingsApi {
  const [ver, setVer] = useState(0)                  // render ulang saat store berubah
  const [activeTool, setActiveTool] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [serverOffsetKnown, setServerOffsetKnown] = useState(true)
  const optsRef = useRef(opts)
  optsRef.current = opts

  // ---------- store per akun + simbol ----------
  const store = useMemo(() => new DrawingStore({
    put: (d: Drawing, v: number | null) => api.putDrawing(accountId, symbol, d, v),
    remove: (id: string) => api.deleteDrawing(accountId, id).then(() => undefined),
    putKeepalive: (d: Drawing, v: number | null) => api.putDrawing(accountId, symbol, d, v, true),
  }, {
    onConflict: (_id, msg) => { setMessage(`${msg}. Gambar dimuat ulang.`); reload() },
    onError: (msg) => setMessage(msg),
  }), [accountId, symbol])  // eslint-disable-line react-hooks/exhaustive-deps

  const symbolKey = useRef('')
  const reload = useCallback(() => {
    if (!accountId || !symbol) return
    api.drawings(accountId, symbol).then((r) => {
      symbolKey.current = r.symbol_key
      setServerOffsetKnown(r.offset_known)
      store.load(r.drawings)
    }, (e: Error) => setMessage(e.message))
  }, [accountId, symbol, store])

  useEffect(() => {
    const off = store.subscribe(() => setVer((n) => n + 1))
    reload()
    const offChanged = live.onDrawingsChanged((e) => {
      if (e.account_id === accountId && e.symbol_key === symbolKey.current) reload()
    })
    const offResync = live.onResync(reload)
    // D7: tab ditutup → kirim antrian sekarang; peringatkan bila masih ada yang gagal
    const onHide = () => store.flushAllNow()
    const onBefore = (e: BeforeUnloadEvent) => { if (store.failing > 0) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('pagehide', onHide)
    window.addEventListener('beforeunload', onBefore)
    return () => {
      off(); offChanged(); offResync()
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('beforeunload', onBefore)
      store.flushAllNow()
      store.dispose()
    }
  }, [store, reload, accountId])

  // Offset jam broker baru terdeteksi (health WS) setelah GET pertama menjawab offset_known=false:
  // muat ulang agar flag server ikut segar. Tanpa ini toolbar tetap abu-abu sampai ganti akun.
  useEffect(() => {
    if (offsetKnown && !serverOffsetKnown) reload()
  }, [offsetKnown, serverOffsetKnown, reload])

  // ---------- event overlay → store ----------
  const handlers = useMemo(() => ({
    onDrawEnd: ({ overlay }: OverlayEvent<unknown>) => {
      const tool = toolOfOverlay(overlay.name)
      if (!tool) return
      const def = toolById(tool)
      const preset = (overlay.extendData as DrawExtend | undefined)?.style ?? {}
      let style: DrawStyle = { ...styleForNew(optsRef.current.style, tool), ...(preset.text ? { text: preset.text } : {}) }
      if (def?.needsText) {
        const text = tool === 'table'
          ? window.prompt('Tabel (kolom dipisah |, baris dipisah ;):', 'Level|Harga;Support|-;Resist|-')
          : window.prompt('Teks:', '')
        if (!text) { chart?.removeOverlay({ id: overlay.id }); setActiveTool(null); return }
        style = { ...style, text }
      }
      store.add({ id: overlay.id, tool, points: toPoints(overlay.points), style, tf_visibility: 'all',
                  locked: false, visible: true, z: store.drawings.size })
      setActiveTool(null)
      if (optsRef.current.stay) setTimeout(() => startRef.current(tool, def?.needsText ? undefined : { text: style.text }), 0)
    },
    onPressedMoveEnd: ({ overlay }: OverlayEvent<unknown>) => {
      if (store.drawings.has(overlay.id)) store.update(overlay.id, { points: toPoints(overlay.points) })
    },
    onSelected: ({ overlay }: OverlayEvent<unknown>) => setSelectedId(overlay.id),
    onRightClick: ({ overlay }: OverlayEvent<unknown>) => { markOverlayRightClick(); if (store.drawings.has(overlay.id)) setSelectedId(overlay.id) },   // T10-1 D7: klik kanan gambar = pilih, bukan menu chart
    onDeselected: ({ overlay }: OverlayEvent<unknown>) => setSelectedId((cur) => (cur === overlay.id ? null : cur)),
    onClick: ({ overlay }: OverlayEvent<unknown>) => {
      if (optsRef.current.cursor === 'eraser' && store.drawings.has(overlay.id)) store.remove(overlay.id)
    },
  }), [store, chart])

  // ---------- store → overlay (sinkron) ----------
  const rendered = useRef(new Map<string, string>())   // id → tanda isi yang sudah digambar
  const extras = useRef(new Map<string, string>())
  const setExtra = useCallback((id: string, text: string) => {
    if ((extras.current.get(id) ?? '') === text) return
    if (text) extras.current.set(id, text)
    else extras.current.delete(id)
    setVer((n) => n + 1)
  }, [])
  useEffect(() => { rendered.current = new Map() }, [chart])
  useEffect(() => {   // T5-5: volume profile tick mengambil data untuk akun + simbol aktif; error tampil sebagai pesan
    setProfileSource({ accountId, symbol, onError: setMessage })
    return () => setProfileSource(null)
  }, [accountId, symbol])
  // cache template bawaan harus sudah ada sebelum gambar pertama dibuat
  useEffect(() => {
    const load = () => { refreshTemplates().catch(() => undefined) }
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])
  useEffect(() => {
    if (!chart) return
    registerDrawingOverlays()
    const want = new Map<string, Drawing>()
    if (!opts.hidden) for (const d of store.list) if (d.visible && visibleOn(d, tf)) want.set(d.id, d)
    setDrawingCount(want.size)
    for (const id of [...rendered.current.keys()]) {
      if (!want.has(id)) { chart.removeOverlay({ id }); rendered.current.delete(id) }
    }
    for (const d of want.values()) {
      const lock = d.locked || opts.lockAll
      const extra = extras.current.get(d.id)
      const sig = JSON.stringify([d.points, d.style, lock, d.z, digits, opts.magnet, extra])
      if (rendered.current.get(d.id) === sig) continue
      const props = {
        id: d.id, lock, zLevel: d.z, mode: MODE[opts.magnet],
        points: d.points.map((q) => ({ timestamp: q.t, value: q.p })),
        extendData: { style: d.style, digits, extra } satisfies DrawExtend,
      }
      if (rendered.current.has(d.id)) chart.overrideOverlay(props)
      else chart.createOverlay({ ...props, name: overlayName(d.tool), groupId: GROUP, ...handlers })
      rendered.current.set(d.id, sig)
    }
  }, [chart, ver, tf, digits, opts.hidden, opts.lockAll, opts.magnet, store, handlers])

  // ---------- aksi ----------
  const blockedReason = !chart ? 'Chart belum siap'
    : !(offsetKnown && serverOffsetKnown) ? 'Menunggu jam server broker terdeteksi' : ''  // D4
  const startTool = useCallback((tool: string, extra: Partial<DrawStyle> = {}) => {
    if (!chart || blockedReason) { setMessage(blockedReason || 'Chart belum siap'); return }
    registerDrawingOverlays()
    chart.createOverlay({
      name: overlayName(tool), id: newId(), groupId: GROUP, mode: MODE[optsRef.current.magnet],
      extendData: { style: { ...DEFAULT_STYLE, ...styleForNew(optsRef.current.style, tool), ...extra }, digits }, ...handlers,
    })
    setActiveTool(tool)
  }, [chart, blockedReason, digits, handlers])
  const startRef = useRef(startTool)
  startRef.current = startTool

  const cancel = useCallback(() => {
    if (!chart) return
    // overlay yang belum selesai digambar tidak ada di store: buang dari chart
    for (const o of chart.getOverlays({ groupId: GROUP })) if (!store.drawings.has(o.id)) chart.removeOverlay({ id: o.id })
    setActiveTool(null)
  }, [chart, store])

  const finishFree = useCallback(() => {
    if (!chart) return
    const o = chart.getOverlays({ groupId: GROUP }).find((x) => !store.drawings.has(x.id))
    if (!o || o.points.length < 2) { cancel(); return }
    handlers.onDrawEnd({ overlay: o, chart })
    chart.removeOverlay({ id: o.id })   // dibuat ulang dari store dengan titik yang sudah selesai
    rendered.current.delete(o.id)
    setVer((n) => n + 1)
  }, [chart, store, handlers, cancel])

  const list = store.list
  const selected = selectedId ? store.drawings.get(selectedId) ?? null : null
  return {
    ready: !!chart, blockedReason, activeTool, selected, list,
    unsaved: store.unsaved, failing: store.failing, canUndo: store.canUndo, canRedo: store.canRedo, count: list.length,
    message, clearMessage: () => setMessage(''),
    startTool, cancel, finishFree, setExtra,
    undo: () => store.undo(), redo: () => store.redo(),
    update: (id, patch) => store.update(id, patch),
    remove: (id) => { store.remove(id); setSelectedId(null) },
    removeAll: () => store.removeAll(),
    clone: (id) => {
      const d = store.drawings.get(id)
      if (!d) return
      const shift = (d.points[1]?.t ?? d.points[0].t) - d.points[0].t || 0
      store.add({ ...d, id: newId(), z: store.drawings.size, points: d.points.map((q) => ({ t: q.t + shift, p: q.p })) })
    },
    select: (id) => setSelectedId(id),
    isPending: (id) => store.isPending(id),
  }
}
