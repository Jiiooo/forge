// Store gambar satu akun + simbol: keadaan lokal, undo/redo, simpan tertunda ke server, antrian ulang (D7).
//
//  ubah lokal ──► tunda 500 ms per objek ──► PUT/DELETE
//                                      ├─ ok      → versi server dicatat
//                                      ├─ jaringan/5xx (termasuk 503 jam server belum terdeteksi) → ulang 2 s → 5 s → 15 s → 60 s (tetap di antrian, "Belum tersimpan")
//                                      └─ 409 (konflik versi)/422 → dibuang dari antrian; onConflict memuat ulang dari server
import { ApiError, type Tf } from '../api'
import type { DrawStyle } from './overlays'

export interface Point { t: number; p: number }
export interface Drawing {
  id: string
  tool: string
  points: Point[]
  style: DrawStyle
  tf_visibility: 'all' | Tf[]
  locked: boolean
  visible: boolean
  z: number
}
export interface ServerDrawing extends Drawing { version: number }

export interface DrawingApi {
  put(d: Drawing, version: number | null): Promise<ServerDrawing>
  remove(id: string): Promise<void>
  putKeepalive?(d: Drawing, version: number | null): Promise<ServerDrawing>   // pagehide: fetch keepalive
}

type Change = { before: Drawing | null; after: Drawing | null }
interface Job { attempt: number; timer: ReturnType<typeof setTimeout> | null; inFlight: boolean }

export const DEBOUNCE_MS = 500
export const RETRY_MS = [2000, 5000, 15000, 60000]
const MAX_UNDO = 100

export const visibleOn = (d: Drawing, tf: Tf) => d.tf_visibility === 'all' || d.tf_visibility.includes(tf)

export class DrawingStore {
  drawings = new Map<string, Drawing>()
  private server = new Map<string, number>()   // id → versi di server (tidak ada = belum/sudah tidak di server)
  private undoStack: Change[] = []
  private redoStack: Change[] = []
  private jobs = new Map<string, Job>()
  private listeners = new Set<() => void>()

  private api: DrawingApi
  private hooks: { onConflict?: (id: string, message: string) => void; onError?: (message: string) => void }

  constructor(api: DrawingApi, hooks: DrawingStore['hooks'] = {}) {
    this.api = api
    this.hooks = hooks
  }

  // ---------- langganan UI ----------
  subscribe(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  private emit() { this.listeners.forEach((l) => l()) }

  get list(): Drawing[] { return [...this.drawings.values()].sort((a, b) => a.z - b.z) }
  get canUndo() { return this.undoStack.length > 0 }
  get canRedo() { return this.redoStack.length > 0 }
  /** Objek yang belum terkonfirmasi tersimpan (tertunda atau sedang diulang). */
  get unsaved() { return this.jobs.size }
  /** Objek yang pernah gagal dikirim dan sedang menunggu ulangan (D7: tanda "Belum tersimpan (n)"). */
  get failing() { return [...this.jobs.values()].filter((j) => j.attempt > 0).length }
  isPending(id: string) { return this.jobs.has(id) }

  /** Muat dari server. Objek yang masih menunggu simpan lokal tidak ditimpa (perubahan lokal menang sampai terkirim). */
  load(rows: ServerDrawing[]) {
    const keep = new Map([...this.drawings].filter(([id]) => this.jobs.has(id)))
    this.drawings = new Map(rows.filter((r) => !keep.has(r.id)).map((r) => [r.id, strip(r)]))
    this.server = new Map(rows.map((r) => [r.id, r.version]))
    for (const [id, d] of keep) this.drawings.set(id, d)
    this.emit()
  }

  // ---------- perubahan (masuk undo) ----------
  add(d: Drawing) { this.apply({ before: null, after: d }) }

  update(id: string, patch: Partial<Drawing>) {
    const cur = this.drawings.get(id)
    if (!cur) return
    this.apply({ before: cur, after: { ...cur, ...patch, id } })
  }

  remove(id: string) {
    const cur = this.drawings.get(id)
    if (cur) this.apply({ before: cur, after: null })
  }

  removeAll() {
    for (const id of [...this.drawings.keys()]) this.remove(id)
  }

  undo() { this.travel(this.undoStack, this.redoStack, (c) => ({ before: c.after, after: c.before })) }
  redo() { this.travel(this.redoStack, this.undoStack, (c) => c) }

  private travel(from: Change[], to: Change[], dir: (c: Change) => Change) {
    const c = from.pop()
    if (!c) return
    to.push(c)
    this.write(dir(c))
  }

  private apply(c: Change) {
    this.undoStack.push(c)
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift()
    this.redoStack = []
    this.write(c)
  }

  private write(c: Change) {
    const id = (c.after ?? c.before)!.id
    if (c.after) this.drawings.set(id, c.after)
    else this.drawings.delete(id)
    this.schedule(id, DEBOUNCE_MS)
    this.emit()
  }

  // ---------- simpan ke server ----------
  private schedule(id: string, delay: number) {
    const job = this.jobs.get(id) ?? { attempt: 0, timer: null, inFlight: false }
    if (job.timer) clearTimeout(job.timer)
    job.timer = setTimeout(() => { void this.flush(id) }, delay)
    this.jobs.set(id, job)
  }

  private async flush(id: string, keepalive = false) {
    const job = this.jobs.get(id)
    if (!job) return
    if (job.inFlight) { this.schedule(id, DEBOUNCE_MS); return }  // perubahan baru saat kiriman berjalan: kirim lagi sesudahnya
    job.timer = null
    job.inFlight = true
    const d = this.drawings.get(id)
    try {
      if (d) {
        const row = await (keepalive ? putKeepalive(this.api, d, this.server.get(id) ?? null) : this.api.put(d, this.server.get(id) ?? null))
        this.server.set(id, row.version)
      } else if (this.server.has(id)) {
        await this.api.remove(id)
        this.server.delete(id)
      }
      job.inFlight = false
      if (!job.timer) this.jobs.delete(id)   // tidak ada perubahan baru selama kiriman
    } catch (e) {
      job.inFlight = false
      if (e instanceof ApiError && (e.status === 409 || e.status === 422)) {
        this.jobs.delete(id)
        if (e.status === 409) this.hooks.onConflict?.(id, e.message)
        else this.hooks.onError?.(e.message)
      } else {
        // jaringan putus / server 5xx: tetap di antrian dan coba lagi (D7)
        const delay = RETRY_MS[Math.min(job.attempt, RETRY_MS.length - 1)]
        job.attempt += 1
        if (!job.timer) this.schedule(id, delay)
      }
    }
    this.emit()
  }

  /** pagehide: kirim semua yang tertunda sekarang (fetch keepalive tetap jalan walau tab ditutup). */
  flushAllNow() {
    for (const [id, job] of this.jobs) {
      if (job.timer) clearTimeout(job.timer)
      job.timer = null
      void this.flush(id, true)
    }
  }

  dispose() {
    for (const job of this.jobs.values()) if (job.timer) clearTimeout(job.timer)
    this.listeners.clear()
  }
}

function strip(r: ServerDrawing): Drawing {
  return { id: r.id, tool: r.tool, points: r.points, style: r.style, tf_visibility: r.tf_visibility,
           locked: r.locked, visible: r.visible, z: r.z }
}

function putKeepalive(api: DrawingApi, d: Drawing, version: number | null) {
  return api.putKeepalive ? api.putKeepalive(d, version) : api.put(d, version)
}
