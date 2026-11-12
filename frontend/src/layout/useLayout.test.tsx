import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ listeners: [] as ((e: { id: string; version: number }) => void)[] }))
vi.mock('../api', () => {
  class ApiError extends Error {
    status: number; extra: Record<string, unknown>
    constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra }
  }
  return {
    ApiError,
    TIMEFRAMES: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
    api: { layouts: vi.fn(), layout: vi.fn(), createLayout: vi.fn(), putLayout: vi.fn() },
    live: { onLayoutsChanged: (l: (e: { id: string; version: number }) => void) => { h.listeners.push(l); return () => {} } },
  }
})

import { api, ApiError } from '../api'
import { DEFAULT_PREFS } from '../store'
import { migrateFromPrefs, serializeDoc } from './layoutDoc'
import { AUTOSAVE_MS, useLayout } from './useLayout'

const mocked = api as unknown as Record<'layouts' | 'layout' | 'createLayout' | 'putLayout', ReturnType<typeof vi.fn>>
const prefs = { ...DEFAULT_PREFS, account: 'a1', perAccount: { a1: { symbol: 'XAUUSD', tf: 'H1' as const } } }
const row = (version = 1, doc = migrateFromPrefs(prefs)) => ({ id: 'lay-0001', name: 'Utama', version, updated_at: 1, created_at: 1, doc })

beforeEach(() => {
  Object.values(mocked).forEach((m) => m.mockReset())
  h.listeners.length = 0
  localStorage.clear()
  mocked.layouts.mockResolvedValue({ layouts: [{ id: 'lay-0001', name: 'Utama', version: 1, updated_at: 1 }] })
  mocked.layout.mockResolvedValue(row())
})
afterEach(() => { vi.useRealTimers() })

const setup = async () => {
  const noop = vi.fn()
  const hook = renderHook(() => useLayout(prefs, noop))
  await waitFor(() => expect(hook.result.current.ready).toBe(true))
  vi.useFakeTimers()
  return { hook, noop }
}
const edit = (hook: Awaited<ReturnType<typeof setup>>['hook'], tf: 'H4' | 'M5' = 'H4') =>
  act(() => hook.result.current.update((d) => ({ ...d, slots: [{ ...d.slots[0], tf }] })))

describe('useLayout', () => {
  it('daftar kosong → migrasi dari prefs, POST "Utama", set defaultLayoutId', async () => {
    mocked.layouts.mockResolvedValueOnce({ layouts: [] }).mockResolvedValue({ layouts: [{ id: 'x', name: 'Utama', version: 1, updated_at: 1 }] })
    mocked.createLayout.mockResolvedValue(row())
    const noop = vi.fn()
    const { result } = renderHook(() => useLayout(prefs, noop))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(mocked.createLayout).toHaveBeenCalledTimes(1)
    const [id, name, doc] = mocked.createLayout.mock.calls[0]
    expect(name).toBe('Utama')
    expect(doc.slots[0]).toMatchObject({ account: 'a1', symbol: 'XAUUSD', tf: 'H1' })
    expect(noop).toHaveBeenCalled()
    expect(id).toMatch(/^[A-Za-z0-9-]{8,64}$/)
  })

  it('409 saat migrasi → muat ulang daftar, tidak error', async () => {
    mocked.layouts.mockResolvedValueOnce({ layouts: [] }).mockResolvedValue({ layouts: [{ id: 'lay-0001', name: 'Utama', version: 1, updated_at: 1 }] })
    mocked.createLayout.mockRejectedValue(new ApiError(409, 'sudah dipakai'))
    const { result } = renderHook(() => useLayout(prefs, vi.fn()))
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.failed).toBe(false)
  })

  it('autosave: debounce 1,5 dtk, satu PUT, tanpa `active`', async () => {
    const { hook } = await setup()
    mocked.putLayout.mockResolvedValue(row(2))
    edit(hook); edit(hook, 'M5')
    await act(async () => { vi.advanceTimersByTime(AUTOSAVE_MS - 100) })
    expect(mocked.putLayout).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(200) })
    expect(mocked.putLayout).toHaveBeenCalledTimes(1)
    const [id, version, patch] = mocked.putLayout.mock.calls[0]
    expect([id, version]).toEqual(['lay-0001', 1])
    expect(JSON.stringify(patch.doc)).not.toContain('"active"')
    expect(patch.doc.slots[0].tf).toBe('M5')
  })

  it('tidak menulis bila isi sama dengan yang tersimpan', async () => {
    const { hook } = await setup()
    const same = serializeDoc(hook.result.current.doc!)
    act(() => hook.result.current.update((d) => ({ ...d, slots: [{ ...d.slots[0] }] })))   // objek baru, isi sama
    await act(async () => { vi.advanceTimersByTime(AUTOSAVE_MS * 2) })
    expect(mocked.putLayout).not.toHaveBeenCalled()
    expect(serializeDoc(hook.result.current.doc!)).toBe(same)
  })

  it('409 → state conflict, tidak menimpa (tidak ada PUT kedua)', async () => {
    const { hook } = await setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocked.putLayout.mockRejectedValue(new ApiError(409, 'diubah', { current: row(5) }))
    edit(hook)
    await act(async () => { vi.advanceTimersByTime(AUTOSAVE_MS + 10) })
    expect(hook.result.current.conflict?.current?.version).toBe(5)
    edit(hook, 'M5')
    await act(async () => { vi.advanceTimersByTime(AUTOSAVE_MS * 3) })
    expect(mocked.putLayout).toHaveBeenCalledTimes(1)
    expect(hook.result.current.doc!.slots[0].tf).toBe('M5')   // state lokal utuh
    warn.mockRestore()
  })

  it('event dari perangkat lain memuat versi baru bila tidak ada perubahan lokal', async () => {
    const { hook } = await setup()
    const remote = migrateFromPrefs(prefs); remote.slots[0].tf = 'D1'
    mocked.layout.mockResolvedValue(row(2, remote))
    await act(async () => { h.listeners.forEach((l) => l({ id: 'lay-0001', version: 2 })) })
    vi.useRealTimers()
    await waitFor(() => expect(hook.result.current.doc!.slots[0].tf).toBe('D1'))
  })

  it('event diabaikan bila ada perubahan lokal tertunda', async () => {
    const { hook } = await setup()
    edit(hook)
    mocked.layout.mockClear()
    await act(async () => { h.listeners.forEach((l) => l({ id: 'lay-0001', version: 2 })) })
    expect(mocked.layout).not.toHaveBeenCalled()
  })
})
