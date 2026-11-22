import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'

const h = vi.hoisted(() => ({ listeners: [] as ((e: { id: string; version: number }) => void)[] }))
vi.mock('../api', () => {
  class ApiError extends Error {
    status: number; extra: Record<string, unknown>
    constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra }
  }
  return {
    ApiError,
    TIMEFRAMES: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
    api: { layouts: vi.fn(), layout: vi.fn(), createLayout: vi.fn(), putLayout: vi.fn(), deleteLayout: vi.fn() },
    live: { onLayoutsChanged: (l: (e: { id: string; version: number }) => void) => { h.listeners.push(l); return () => {} } },
  }
})

import { api, ApiError } from '../api'
import { DEFAULT_PREFS } from '../store'
import { migrateFromPrefs } from './layoutDoc'
import { useLayout, AUTOSAVE_MS } from './useLayout'
import { LayoutMenu, LayoutConflictBanner, shortName } from './LayoutMenu'

const m = api as unknown as Record<'layouts' | 'layout' | 'createLayout' | 'putLayout' | 'deleteLayout', ReturnType<typeof vi.fn>>
const prefs = { ...DEFAULT_PREFS, account: 'a1', perAccount: { a1: { symbol: 'XAUUSD', tf: 'H1' as const } } }
const doc = () => migrateFromPrefs(prefs)
const row = (id: string, name: string, version = 1) => ({ id, name, version, updated_at: 1, created_at: 1, doc: doc() })
const metas = [{ id: 'A', name: 'Utama', version: 1, updated_at: 1 }, { id: 'B', name: 'Scalping', version: 1, updated_at: 1 }]

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset())
  h.listeners.length = 0
  localStorage.clear()
  m.layouts.mockResolvedValue({ layouts: metas })
  m.layout.mockImplementation(async (id: string) => row(id, id === 'A' ? 'Utama' : 'Scalping'))
})
afterEach(() => { vi.useRealTimers(); cleanup() })

const setup = async () => {
  const hook = renderHook(() => useLayout(prefs, vi.fn()))
  await waitFor(() => expect(hook.result.current.ready).toBe(true))
  return hook
}
type Hook = Awaited<ReturnType<typeof setup>>
const edit = (hook: Hook) => act(() => hook.result.current.update((d) => ({ ...d, slots: [{ ...d.slots[0], tf: 'H4' }] })))

describe('manajer layout (hook)', () => {
  it('simpan sebagai dengan nama duplikat: galat, layout aktif tidak berganti', async () => {
    const hook = await setup()
    m.createLayout.mockRejectedValue(new ApiError(409, 'Nama "Utama" sudah dipakai'))
    await expect(act(() => hook.result.current.saveAs('Utama'))).rejects.toThrow('sudah dipakai')
    expect(hook.result.current.id).toBe('A')
  })

  it('hapus layout aktif pindah ke fallback; hapus terakhir ditolak server (422)', async () => {
    const hook = await setup()
    m.deleteLayout.mockResolvedValue({ deleted: true })
    m.layouts.mockResolvedValue({ layouts: [metas[1]] })
    await act(() => hook.result.current.remove('A', 'B'))
    expect(hook.result.current.id).toBe('B')
    m.deleteLayout.mockRejectedValue(new ApiError(422, 'Layout terakhir tidak bisa dihapus'))
    await expect(act(() => hook.result.current.remove('B'))).rejects.toThrow('terakhir')
    expect(hook.result.current.id).toBe('B')
  })

  it('autosave mati: perubahan tidak memicu PUT; saveNow memicu tepat satu PUT', async () => {
    const hook = await setup()
    m.putLayout.mockResolvedValue(row('A', 'Utama', 2))
    act(() => hook.result.current.update((d) => ({ ...d, autosave: false })))
    vi.useFakeTimers()
    edit(hook)
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_MS * 3) })
    expect(m.putLayout).not.toHaveBeenCalled()
    expect(hook.result.current.dirty).toBe(true)
    await act(async () => { await hook.result.current.saveNow() })
    expect(m.putLayout).toHaveBeenCalledTimes(1)
    expect(hook.result.current.dirty).toBe(false)
  })

  it('409: konflik; Timpa kirim PUT dengan versi current; Muat ulang pakai doc server', async () => {
    const hook = await setup()
    m.putLayout.mockRejectedValueOnce(new ApiError(409, 'x', { current: row('A', 'Utama', 5) }))
    vi.useFakeTimers()
    edit(hook)
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_MS + 10) })
    vi.useRealTimers()
    await waitFor(() => expect(hook.result.current.conflict).not.toBeNull())
    m.putLayout.mockResolvedValue(row('A', 'Utama', 6))
    await act(() => hook.result.current.overwrite())
    expect(m.putLayout).toHaveBeenLastCalledWith('A', 5, expect.anything())
    expect(hook.result.current.conflict).toBeNull()

    m.putLayout.mockRejectedValueOnce(new ApiError(409, 'x', { current: row('A', 'Utama', 9) }))
    act(() => hook.result.current.update((d) => ({ ...d, slots: [{ ...d.slots[0], tf: 'M5' }] })))
    await act(() => hook.result.current.saveNow())
    await waitFor(() => expect(hook.result.current.conflict).not.toBeNull())
    m.layout.mockResolvedValue(row('A', 'Utama', 9))
    await act(() => hook.result.current.reloadFromServer())
    expect(hook.result.current.conflict).toBeNull()
    expect(hook.result.current.doc!.slots[0].tf).toBe('H1')
  })

  it('layouts_changed saat ada perubahan lokal: konflik, bukan muat diam-diam', async () => {
    const hook = await setup()
    act(() => hook.result.current.update((d) => ({ ...d, autosave: false })))
    edit(hook)
    m.layout.mockClear()
    act(() => h.listeners.forEach((l) => l({ id: 'A', version: 7 })))
    expect(hook.result.current.conflict).not.toBeNull()
    expect(m.layout).not.toHaveBeenCalled()
  })

  it('ganti layout aktif tidak memicu PUT', async () => {
    const hook = await setup()
    await act(() => hook.result.current.switchTo('B'))
    expect(hook.result.current.id).toBe('B')
    expect(m.putLayout).not.toHaveBeenCalled()
    expect(localStorage.getItem('forge.activeLayout')).toBe('B')
  })
})

describe('LayoutMenu', () => {
  const props = (o: Partial<ComponentProps<typeof LayoutMenu>> = {}) => ({
    layouts: metas, activeId: 'A', activeName: 'Utama', autosave: true, dirty: false,
    onSwitch: vi.fn().mockResolvedValue(undefined), onSave: vi.fn().mockResolvedValue(undefined), onSaveAs: vi.fn().mockResolvedValue(undefined),
    onRename: vi.fn().mockResolvedValue(undefined), onSetDefault: vi.fn(), onAutosave: vi.fn(), onDelete: vi.fn().mockResolvedValue(undefined), ...o,
  })

  it('nama panjang dipotong dengan title penuh', () => {
    const long = 'N'.repeat(40)
    render(<LayoutMenu {...props({ activeName: long })} />)
    const btn = screen.getByTitle(long)
    expect(btn.textContent).toContain('N'.repeat(24) + '…')
    expect(shortName(long)).toBe('N'.repeat(24) + '…')
  })

  it('hapus nonaktif untuk layout terakhir; titik warn hanya saat dirty + autosave mati', () => {
    const { rerender } = render(<LayoutMenu {...props({ layouts: [metas[0]] })} />)
    fireEvent.click(screen.getByRole('button', { name: /Utama/ }))
    expect(screen.getByRole('menuitem', { name: /Hapus/ }).hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('img', { name: 'Belum disimpan' })).toBeNull()
    rerender(<LayoutMenu {...props({ dirty: true, autosave: false })} />)
    expect(screen.getByRole('img', { name: 'Belum disimpan' })).toBeTruthy()
  })

  it('simpan sebagai duplikat menampilkan galat di dialog', async () => {
    const onSaveAs = vi.fn().mockRejectedValue(new Error('Nama "Utama" sudah dipakai'))
    render(<LayoutMenu {...props({ onSaveAs })} />)
    fireEvent.click(screen.getByRole('button', { name: /Utama/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Simpan sebagai/ }))
    fireEvent.change(screen.getByLabelText('Nama layout'), { target: { value: 'Utama' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect((await screen.findByRole('alert')).textContent).toContain('sudah dipakai')
  })

  it('ganti layout saat dirty + autosave mati meminta konfirmasi dulu', () => {
    const p = props({ dirty: true, autosave: false })
    render(<LayoutMenu {...p} />)
    fireEvent.click(screen.getByRole('button', { name: /Utama/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Scalping/ }))
    expect(p.onSwitch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Buang & ganti' }))
    expect(p.onSwitch).toHaveBeenCalledWith('B')
  })

  it('banner konflik punya Muat ulang dan Timpa', () => {
    const r = vi.fn(), o = vi.fn()
    render(<LayoutConflictBanner onReload={r} onOverwrite={o} />)
    fireEvent.click(screen.getByRole('button', { name: 'Muat ulang' }))
    fireEvent.click(screen.getByRole('button', { name: 'Timpa' }))
    expect(r).toHaveBeenCalled(); expect(o).toHaveBeenCalled()
  })
})
