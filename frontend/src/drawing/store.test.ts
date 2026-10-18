import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api'
import { DEBOUNCE_MS, DrawingStore, RETRY_MS, visibleOn, type Drawing, type DrawingApi, type ServerDrawing } from './store'

const D = (id: string, p = 4100): Drawing => ({
  id, tool: 'trendline', points: [{ t: 1, p }, { t: 2, p: p + 10 }], style: { color: '#2962ff', width: 1, dashed: false },
  tf_visibility: 'all', locked: false, visible: true, z: 0,
})

function fakeApi() {
  const server = new Map<string, ServerDrawing>()
  const api = {
    calls: [] as string[],
    fail: 0 as number,          // jumlah panggilan berikutnya yang gagal jaringan
    conflict: false,
    unavailable: 0 as number,   // jumlah panggilan berikutnya yang dijawab 503
    put: vi.fn(async (d: Drawing, version: number | null) => {
      api.calls.push(`put ${d.id} v${version}`)
      if (api.fail > 0) { api.fail--; throw new TypeError('Failed to fetch') }
      if (api.unavailable > 0) { api.unavailable--; throw new ApiError(503, 'Menunggu jam server broker terdeteksi') }
      if (api.conflict) throw new ApiError(409, 'Gambar sudah diubah di perangkat lain')
      const cur = server.get(d.id)
      const row = { ...d, version: (cur?.version ?? 0) + 1 }
      server.set(d.id, row)
      return row
    }),
    remove: vi.fn(async (id: string) => { api.calls.push(`del ${id}`); server.delete(id) }),
  }
  return { api: api as typeof api & DrawingApi, server }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('DrawingStore', () => {
  it('simpan ditunda 500 ms: beberapa perubahan cepat → satu PUT dengan isi terakhir', async () => {
    const { api } = fakeApi()
    const s = new DrawingStore(api)
    s.add(D('a'))
    s.update('a', { points: [{ t: 1, p: 1 }, { t: 2, p: 2 }] })
    s.update('a', { locked: true })
    expect(s.unsaved).toBe(1)
    await tick(DEBOUNCE_MS - 1)
    expect(api.put).not.toHaveBeenCalled()
    await tick(1)
    expect(api.calls).toEqual(['put a vnull'])
    expect(api.put.mock.calls[0][0]).toMatchObject({ locked: true, points: [{ t: 1, p: 1 }, { t: 2, p: 2 }] })
    expect(s.unsaved).toBe(0)
    s.update('a', { z: 2 })
    await tick(DEBOUNCE_MS)
    expect(api.calls.at(-1)).toBe('put a v1')   // versi server dibawa
  })

  it('undo/redo tambah, ubah, hapus ikut tersimpan ke server', async () => {
    const { api, server } = fakeApi()
    const s = new DrawingStore(api)
    s.add(D('a'))
    await tick(DEBOUNCE_MS)
    s.update('a', { points: [{ t: 9, p: 9 }] })
    await tick(DEBOUNCE_MS)
    s.undo()
    expect(s.drawings.get('a')!.points[0].t).toBe(1)
    await tick(DEBOUNCE_MS)
    expect(server.get('a')!.points[0].t).toBe(1)
    s.redo()
    await tick(DEBOUNCE_MS)
    expect(server.get('a')!.points[0].t).toBe(9)
    s.remove('a')
    await tick(DEBOUNCE_MS)
    expect(server.has('a')).toBe(false)
    s.undo()   // hapus dibatalkan → dibuat lagi di server (versi null)
    await tick(DEBOUNCE_MS)
    expect(server.has('a')).toBe(true)
    expect(api.calls.at(-1)).toBe('put a vnull')
    expect(s.canRedo).toBe(true)
    s.add(D('b'))
    expect(s.canRedo).toBe(false)   // perubahan baru menghapus redo
  })

  it('D7: gagal jaringan → tetap di antrian, diulang 2/5/15/60 dtk, lalu tersimpan', async () => {
    const { api, server } = fakeApi()
    const s = new DrawingStore(api)
    api.fail = 3
    s.add(D('a'))
    await tick(DEBOUNCE_MS)
    expect(s.failing).toBe(1)
    await tick(RETRY_MS[0])
    await tick(RETRY_MS[1])
    expect(api.put).toHaveBeenCalledTimes(3)
    expect(s.failing).toBe(1)
    await tick(RETRY_MS[2])
    expect(server.has('a')).toBe(true)
    expect(s.unsaved).toBe(0)
    expect(s.failing).toBe(0)
  })

  it('409 → dibuang dari antrian dan onConflict dipanggil', async () => {
    const { api } = fakeApi()
    const onConflict = vi.fn()
    const s = new DrawingStore(api, { onConflict })
    api.conflict = true
    s.add(D('a'))
    await tick(DEBOUNCE_MS)
    expect(onConflict).toHaveBeenCalledWith('a', 'Gambar sudah diubah di perangkat lain')
    expect(s.unsaved).toBe(0)
    await tick(60_000)
    expect(api.put).toHaveBeenCalledTimes(1)
  })

  it('503 (jam server belum terdeteksi) → tetap di antrian, onConflict tidak dipanggil, lalu tersimpan', async () => {
    const { api, server } = fakeApi()
    const onConflict = vi.fn()
    const s = new DrawingStore(api, { onConflict })
    api.unavailable = 1
    s.add(D('a'))
    await tick(DEBOUNCE_MS)
    expect(api.put).toHaveBeenCalledTimes(1)
    expect(s.unsaved).toBe(1)
    expect(s.failing).toBe(1)
    expect(onConflict).not.toHaveBeenCalled()
    await tick(RETRY_MS[0])
    expect(api.put).toHaveBeenCalledTimes(2)
    expect(server.has('a')).toBe(true)
    expect(s.unsaved).toBe(0)
    expect(onConflict).not.toHaveBeenCalled()
  })

  it('load dari server tidak menimpa objek yang masih menunggu simpan', async () => {
    const { api } = fakeApi()
    const s = new DrawingStore(api)
    s.add(D('local', 1))
    s.load([{ ...D('local', 999), version: 3 }, { ...D('remote', 5), version: 1 }])
    expect(s.drawings.get('local')!.points[0].p).toBe(1)
    expect(s.drawings.get('remote')!.points[0].p).toBe(5)
    await tick(DEBOUNCE_MS)
    expect(api.calls).toEqual(['put local v3'])   // memakai versi server terbaru
  })

  it('removeAll + flushAllNow mengirim tanpa menunggu tunda', async () => {
    const { api, server } = fakeApi()
    const s = new DrawingStore(api)
    s.add(D('a')); s.add(D('b'))
    await tick(DEBOUNCE_MS)
    s.removeAll()
    s.flushAllNow()
    await tick(0)
    expect(server.size).toBe(0)
  })

  it('visibilitas TF (D5)', () => {
    expect(visibleOn(D('a'), 'M15')).toBe(true)
    expect(visibleOn({ ...D('a'), tf_visibility: ['H1', 'H4'] }, 'M15')).toBe(false)
    expect(visibleOn({ ...D('a'), tf_visibility: ['H1', 'H4'] }, 'H4')).toBe(true)
  })
})
