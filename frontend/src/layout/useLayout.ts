// Layout aktif dari server (Tahap 10, T13C-1): muat/migrasi, autosave stabil (E10-4), muat ulang dari perangkat lain.
// Layout aktif per perangkat: localStorage `forge.activeLayout` → `defaultLayoutId` di ui_settings → layout pertama (E10-3).
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, live, type LayoutMeta, type ServerLayout } from '../api'
import type { UiPrefs } from '../store'
import { migrateFromPrefs, normalizeLayoutDoc, serializeDoc, type LayoutDoc } from './layoutDoc'

export const AUTOSAVE_MS = 1500
const ACTIVE_KEY = 'forge.activeLayout'
const MAIN_NAME = 'Utama'

function readActive(): string | null {
  try { return localStorage.getItem(ACTIVE_KEY) } catch { return null }
}
function writeActive(id: string) {
  try { localStorage.setItem(ACTIVE_KEY, id) } catch { /* mode privat / diblokir */ }
}

export interface LayoutConflict { current: ServerLayout | null }

export interface LayoutState {
  ready: boolean
  id: string | null
  name: string
  doc: LayoutDoc | null
  conflict: LayoutConflict | null
  failed: boolean                  // gagal dimuat: pemanggil jatuh balik ke prefs lama
  getDoc: () => LayoutDoc | null   // isi terbaru (sinkron, termasuk perubahan yang belum dirender)
  /** Ubah isi layout aktif; disimpan otomatis bila stabil dan berbeda dari yang tersimpan. */
  update: (f: (d: LayoutDoc) => LayoutDoc) => void
  // ---- T13C-2: manajer layout ----
  layouts: LayoutMeta[]
  dirty: boolean                   // ada perubahan yang belum tersimpan di server
  /** Ganti layout aktif (per perangkat, tidak menulis server). */
  switchTo: (id: string) => Promise<void>
  /** Simpan sebagai layout baru dan jadikan aktif. Melempar ApiError (409 nama dipakai) tanpa mengganti layout aktif. */
  saveAs: (name: string) => Promise<void>
  rename: (name: string) => Promise<void>
  /** Hapus layout; bila yang aktif, pindah ke `fallbackId`/pertama. 422 untuk layout terakhir. */
  remove: (id: string, fallbackId?: string) => Promise<void>
  /** Simpan sekarang (Ctrl+S), juga saat autosave mati. */
  saveNow: () => Promise<void>
  /** Konflik: timpa server dengan isi lokal memakai versi `current`. */
  overwrite: () => Promise<void>
  /** Konflik: buang isi lokal, pakai versi server. */
  reloadFromServer: () => Promise<void>
}

export function useLayout(prefs: UiPrefs | null, updatePrefs: (f: (p: UiPrefs) => UiPrefs) => void): LayoutState {
  const [cur, setCur] = useState<{ id: string; name: string; doc: LayoutDoc } | null>(null)
  const [conflict, setConflict] = useState<LayoutConflict | null>(null)
  const [failed, setFailed] = useState(false)
  const [layouts, setLayouts] = useState<LayoutMeta[]>([])
  const [dirty, setDirty] = useState(false)
  const docRef = useRef<LayoutDoc | null>(null)
  const idRef = useRef<string | null>(null)
  const versionRef = useRef(0)
  const savedRef = useRef('')               // JSON terakhir yang diketahui tersimpan di server
  const timer = useRef<number | undefined>(undefined)
  const saving = useRef(false)
  const started = useRef(false)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const updatePrefsRef = useRef(updatePrefs)
  updatePrefsRef.current = updatePrefs

  const syncDirty = useCallback(() => {
    setDirty(!!docRef.current && serializeDoc(docRef.current) !== savedRef.current)
  }, [])
  const refreshList = useCallback(async () => {
    try { setLayouts((await api.layouts()).layouts) } catch { /* daftar lama tetap */ }
  }, [])
  const adopt = useCallback((row: ServerLayout) => {
    const doc = normalizeLayoutDoc(row.doc)
    docRef.current = doc
    idRef.current = row.id
    versionRef.current = row.version
    savedRef.current = serializeDoc(doc)
    setConflict(null)
    setCur({ id: row.id, name: row.name, doc })
    setDirty(false)
    writeActive(row.id)
  }, [])

  const save = useCallback(async (force = false) => {
    timer.current = undefined
    const doc = docRef.current, id = idRef.current
    if (!doc || !id || saving.current) return
    const json = serializeDoc(doc)
    if (json === savedRef.current || (!doc.autosave && !force)) return
    saving.current = true
    try {
      const row = await api.putLayout(id, versionRef.current, { doc: JSON.parse(json) })
      if (idRef.current === id) { versionRef.current = row.version; savedRef.current = json; syncDirty() }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        console.warn('Layout diubah di perangkat lain; perubahan lokal tidak menimpa.')
        const c = { current: (e.extra.current as ServerLayout | undefined) ?? null }
        conflictRef.current = c           // sinkron: `finally` di bawah tidak boleh menjadwalkan simpan ulang
        setConflict(c)
      } else console.warn('Layout gagal disimpan', e)
    } finally {
      saving.current = false
      // perubahan yang masuk selama PUT berjalan
      if (idRef.current === id && !conflictRef.current && docRef.current?.autosave && serializeDoc(docRef.current) !== savedRef.current) schedule()
    }
  }, [])                                    // eslint-disable-line react-hooks/exhaustive-deps
  const conflictRef = useRef<LayoutConflict | null>(null)
  conflictRef.current = conflict
  const schedule = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void save() }, AUTOSAVE_MS)
  }, [save])

  const getDoc = useCallback(() => docRef.current, [])
  const update = useCallback((f: (d: LayoutDoc) => LayoutDoc) => {
    const base = docRef.current
    if (!base) return
    const next = f(base)
    if (next === base) return
    docRef.current = next
    setCur((c) => (c ? { ...c, doc: next } : c))
    syncDirty()
    if (!conflictRef.current && next.autosave && serializeDoc(next) !== savedRef.current) schedule()
    else if (!next.autosave) window.clearTimeout(timer.current), timer.current = undefined
  }, [schedule, syncDirty])

  // muat daftar sekali, setelah prefs ada (migrasi butuh prefs)
  useEffect(() => {
    if (!prefs || started.current) return
    started.current = true
    void (async () => {
      try {
        let list = (await api.layouts()).layouts
        let migratedId: string | null = null
        if (!list.length) {
          const id = crypto.randomUUID()
          try {
            await api.createLayout(id, MAIN_NAME, migrateFromPrefs(prefsRef.current!))
            migratedId = id
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 409)) throw e   // perangkat lain menyusul: muat ulang daftar
          }
          list = (await api.layouts()).layouts
        }
        const stored = readActive()
        const def = prefsRef.current?.defaultLayoutId
        const pick = list.find((l) => l.id === stored) ?? list.find((l) => l.id === def) ?? list.find((l) => l.id === migratedId) ?? list[0]
        if (migratedId && !def) updatePrefsRef.current((p) => ({ ...p, defaultLayoutId: migratedId! }))
        setLayouts(list)
        adopt(await api.layout(pick.id))
      } catch (e) {
        console.warn('Layout gagal dimuat', e)
        setFailed(true)
      }
    })()
  }, [prefs, adopt])

  // layout aktif diubah di perangkat lain: muat versi baru bila tidak ada perubahan lokal tertunda
  useEffect(() => live.onLayoutsChanged((evt) => {
    void refreshList()
    if (evt.id !== idRef.current || evt.version <= versionRef.current) return
    const pending = timer.current !== undefined || saving.current ||
      (docRef.current ? serializeDoc(docRef.current) !== savedRef.current : false)
    if (pending) {
      if (!saving.current) { const c = { current: null }; conflictRef.current = c; setConflict(c) }
      return
    }
    api.layout(evt.id).then((row) => { if (idRef.current === row.id && row.version > versionRef.current) adopt(row) }, () => {})
  }), [adopt, refreshList])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const switchTo = useCallback(async (id: string) => {
    if (id === idRef.current) return
    window.clearTimeout(timer.current); timer.current = undefined
    adopt(await api.layout(id))
  }, [adopt])

  const saveAs = useCallback(async (name: string) => {
    const doc = docRef.current
    if (!doc) return
    const id = crypto.randomUUID()
    const row = await api.createLayout(id, name, JSON.parse(serializeDoc(doc)))   // 409 → lempar; aktif tidak berubah
    window.clearTimeout(timer.current); timer.current = undefined
    adopt(row)
    void refreshList()
  }, [adopt, refreshList])

  const rename = useCallback(async (name: string) => {
    const id = idRef.current
    if (!id) return
    saving.current = true     // event WS dari PUT ini sendiri bukan konflik
    let row: ServerLayout
    try { row = await api.putLayout(id, versionRef.current, { name }) } finally { saving.current = false }
    versionRef.current = row.version
    setCur((c) => (c && c.id === id ? { ...c, name: row.name } : c))
    void refreshList()
  }, [refreshList])

  const remove = useCallback(async (id: string, fallbackId?: string) => {
    await api.deleteLayout(id)
    const rest = (await api.layouts()).layouts
    setLayouts(rest)
    if (id === idRef.current) {
      const next = rest.find((l) => l.id === fallbackId) ?? rest[0]
      if (next) { window.clearTimeout(timer.current); timer.current = undefined; adopt(await api.layout(next.id)) }
    }
  }, [adopt])

  const saveNow = useCallback(async () => {
    window.clearTimeout(timer.current); timer.current = undefined
    await save(true)
  }, [save])

  const overwrite = useCallback(async () => {
    const id = idRef.current, doc = docRef.current
    if (!id || !doc) return
    let ver = conflictRef.current?.current?.version
    if (ver === undefined) ver = (await api.layout(id)).version
    versionRef.current = ver
    conflictRef.current = null
    setConflict(null)
    await save(true)
  }, [save])

  const reloadFromServer = useCallback(async () => {
    const id = idRef.current
    if (!id) return
    window.clearTimeout(timer.current); timer.current = undefined
    adopt(await api.layout(id))
  }, [adopt])

  return {
    ready: cur !== null, id: cur?.id ?? null, name: cur?.name ?? '', doc: cur?.doc ?? null, conflict, failed, getDoc, update,
    layouts, dirty, switchTo, saveAs, rename, remove, saveNow, overwrite, reloadFromServer,
  }
}
