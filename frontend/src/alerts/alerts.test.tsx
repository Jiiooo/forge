import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { AlertRow, AlertFired } from '../api'

const h = vi.hoisted(() => {
  const listeners = { changed: new Set<(e: any) => void>(), fired: new Set<(e: any) => void>(), resync: new Set<() => void>(),
                      quote: new Set<(q: any) => void>() }
  class ApiError extends Error {
    status: number
    constructor(status: number, message: string) { super(message); this.status = status }
  }
  return {
    listeners, ApiError,
    api: {
      alerts: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
      push: { key: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn(), test: vi.fn() },
    },
    live: {
      onAlertsChanged: (l: (e: any) => void) => { listeners.changed.add(l); return () => listeners.changed.delete(l) },
      onAlertFired: (l: (e: any) => void) => { listeners.fired.add(l); return () => listeners.fired.delete(l) },
      onResync: (l: () => void) => { listeners.resync.add(l); return () => listeners.resync.delete(l) },
      subscribeQuotes: (_a: string, _s: string, l: (q: any) => void) => { listeners.quote.add(l); return () => listeners.quote.delete(l) },
    },
  }
})
vi.mock('../api', () => ({ api: h.api, live: h.live, ApiError: h.ApiError }))

import { AlertDialog } from './AlertDialog'
import { AlertsTab } from './AlertsTab'
import { alertLinesFor, checkDraft, sideWarning } from './alertLines'
import { deviceLabel, disablePush, enablePush, INSECURE_TEXT, pushSupport, UNSUPPORTED_TEXT, type PushEnv } from './notify'
import { useAlerts } from './useAlerts'


const row = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: 'alert0001', account_id: 'ex1', symbol: 'BTCUSD', cond: 'cross', price: 100, ref_side: -1, message: 'tembus', status: 'active',
  version: 1, created_at: 1_000, updated_at: 1_000, fired_at: null, fired_price: null, ...over })

beforeEach(() => {
  h.api.alerts.list.mockResolvedValue({ alerts: [row()], monitored: true })
  h.api.alerts.create.mockResolvedValue({ alert: row(), created: true })
  h.api.alerts.update.mockResolvedValue({ alert: row() })
  h.api.alerts.remove.mockResolvedValue({ deleted: true })
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('alertLines (murni)', () => {
  it('hanya alert aktif pada simbol ini; tidak dipantau → monitored=false', () => {
    const lines = alertLinesFor([row(), row({ id: 'b', status: 'fired' }), row({ id: 'c', symbol: 'XAUUSD' })], 'BTCUSD', false)
    expect(lines.map((l) => l.id)).toEqual(['alert0001'])
    expect(lines[0].monitored).toBe(false)
  })
  it('peringatan sisi untuk naik/turun saja', () => {
    expect(sideWarning('up', 100, 105)).toMatch(/sudah di atas/)
    expect(sideWarning('down', 100, 95)).toMatch(/sudah di bawah/)
    expect(sideWarning('up', 100, 95)).toBeNull()
    expect(sideWarning('down', 100, 105)).toBeNull()
    expect(sideWarning('cross', 100, 105)).toBeNull()
    expect(sideWarning('up', 100, null)).toBeNull()
  })
  it('validasi isian', () => {
    expect(checkDraft('', '').error).toMatch(/Harga/)
    expect(checkDraft('0', '').error).toMatch(/Harga/)
    expect(checkDraft('abc', '').error).toMatch(/Harga/)
    expect(checkDraft('1', 'x'.repeat(201)).error).toMatch(/200/)
    expect(checkDraft('4170,5', 'ok')).toEqual({ price: 4170.5, error: null })
  })
})

describe('AlertDialog', () => {
  const setup = () => {
    const onClose = vi.fn(), onCreated = vi.fn()
    render(<AlertDialog accountId="ex1" symbol="BTCUSD" label="BTCUSD" digits={2} onClose={onClose} onCreated={onCreated} />)
    return { onClose, onCreated }
  }
  const quote = (bid: number) => act(() => h.listeners.quote.forEach((l) => l({ bid })))

  it('harga bawaan = bid; buat alert → POST dengan id uuid, lalu tutup', async () => {
    const { onClose, onCreated } = setup()
    quote(4170.5)
    expect((screen.getByLabelText('Harga alert') as HTMLInputElement).value).toBe('4170.50')
    fireEvent.change(screen.getByLabelText('Pesan alert'), { target: { value: 'hai' } })
    fireEvent.click(screen.getByText('Buat alert'))
    await waitFor(() => expect(h.api.alerts.create).toHaveBeenCalledTimes(1))
    const body = h.api.alerts.create.mock.calls[0][0]
    expect(body).toMatchObject({ account_id: 'ex1', symbol: 'BTCUSD', cond: 'cross', price: 4170.5, message: 'hai' })
    expect(body.id.length).toBeGreaterThanOrEqual(8)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
  })

  it('validasi: harga kosong/nol menonaktifkan tombol dan menampilkan galat', () => {
    setup()
    fireEvent.change(screen.getByLabelText('Harga alert'), { target: { value: '0' } })
    expect((screen.getByText('Buat alert') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toMatch(/Harga harus angka/)
    fireEvent.change(screen.getByLabelText('Harga alert'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('Pesan alert'), { target: { value: 'x'.repeat(201) } })
    expect((screen.getByText('Buat alert') as HTMLButtonElement).disabled).toBe(true)
    expect(h.api.alerts.create).not.toHaveBeenCalled()
  })

  it('peringatan sisi tampil untuk Naik di atas saat bid sudah di atas, tetapi tetap boleh dibuat', async () => {
    setup()
    quote(110)
    fireEvent.change(screen.getByLabelText('Harga alert'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('Kondisi alert'), { target: { value: 'up' } })
    expect(screen.getByRole('note').textContent).toMatch(/hanya terpicu setelah harga turun lalu naik/)
    fireEvent.click(screen.getByText('Buat alert'))
    await waitFor(() => expect(h.api.alerts.create).toHaveBeenCalled())
  })

  it('503 → pesan "Menunggu harga" yang jelas', async () => {
    h.api.alerts.create.mockRejectedValue(new h.ApiError(503, 'Menunggu harga'))
    const { onClose } = setup()
    fireEvent.change(screen.getByLabelText('Harga alert'), { target: { value: '100' } })
    fireEvent.click(screen.getByText('Buat alert'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Menunggu harga dari akun ini/)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('useAlerts', () => {
  const fired = (over: Partial<AlertFired> = {}): AlertFired =>
    ({ id: 'alert0001', account_id: 'ex1', symbol: 'BTCUSD', price: 101.5, message: 'tembus', fired_at: 5_000, ...over })

  it('alerts_changed memuat ulang dan membawa monitored', async () => {
    const { result } = renderHook(() => useAlerts('ex1'))
    await waitFor(() => expect(result.current.alerts).toHaveLength(1))
    h.api.alerts.list.mockResolvedValue({ alerts: [row(), row({ id: 'b' })], monitored: false })
    act(() => h.listeners.changed.forEach((l) => l({ account_id: 'ex1', monitored: false })))
    await waitFor(() => expect(result.current.alerts).toHaveLength(2))
    expect(result.current.monitored).toBe(false)
    act(() => h.listeners.changed.forEach((l) => l({ account_id: 'other', monitored: true })))   // akun lain diabaikan
    expect(h.api.alerts.list).toHaveBeenCalledTimes(2)
  })

  it('resync memuat ulang', async () => {
    renderHook(() => useAlerts('ex1'))
    await waitFor(() => expect(h.api.alerts.list).toHaveBeenCalledTimes(1))
    act(() => h.listeners.resync.forEach((l) => l()))
    await waitFor(() => expect(h.api.alerts.list).toHaveBeenCalledTimes(2))
  })

  it('alert_fired → toast + suara sekali walau event sama datang lagi (resync); event baru tetap toast', async () => {
    const sound = vi.fn()
    const { result } = renderHook(() => useAlerts('ex1', (s) => s, () => 2, sound))
    act(() => h.listeners.fired.forEach((l) => l(fired())))
    expect(result.current.toast).toBe('⏰ BTCUSD tembus @ 101.50')
    act(() => result.current.dismissToast())
    act(() => h.listeners.fired.forEach((l) => l(fired())))      // duplikat
    expect(result.current.toast).toBe('')
    expect(sound).toHaveBeenCalledTimes(1)
    act(() => h.listeners.fired.forEach((l) => l(fired({ fired_at: 9_000 }))))   // terpicu lagi setelah diaktifkan ulang
    expect(sound).toHaveBeenCalledTimes(2)
  })
})

describe('AlertsTab', () => {
  const tabProps = { accountId: 'ex1', display: (s: string) => s, digits: () => 2 }

  it('kosong → petunjuk', () => {
    render(<AlertsTab {...tabProps} alerts={[]} monitored reload={vi.fn()} />)
    expect(screen.getByText(/Belum ada alert/)).toBeTruthy()
  })

  it('aktifkan ulang alert terpicu dan hapus', async () => {
    const reload = vi.fn()
    render(<AlertsTab {...tabProps} monitored reload={reload}
                      alerts={[row({ status: 'fired', fired_at: 2_000, fired_price: 101, version: 4 }), row({ id: 'b', symbol: 'XAUUSD' })]} />)
    expect(screen.getByText(/Terpicu/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Aktifkan ulang alert BTCUSD'))
    await waitFor(() => expect(h.api.alerts.update).toHaveBeenCalledWith('alert0001', { version: 4, reactivate: true }))
    fireEvent.click(screen.getByLabelText('Hapus alert XAUUSD'))
    await waitFor(() => expect(h.api.alerts.remove).toHaveBeenCalledWith('ex1', 'b'))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2))
  })

  it('mode kartu (HP): sel berkelas kartu dan tombol aksi tetap ada di DOM', () => {
    const { container } = render(<AlertsTab {...tabProps} monitored reload={vi.fn()}
                                            alerts={[row({ status: 'fired', fired_at: 2_000, fired_price: 101 })]} />)
    expect(container.querySelector('table.alerts-table')).toBeTruthy()
    for (const c of ['c-sym', 'c-cond', 'c-price', 'c-msg', 'c-status', 'c-act']) expect(container.querySelector(`td.${c}`)).toBeTruthy()
    const act = container.querySelector('td.c-act')!
    expect(act.querySelectorAll('button').length).toBe(2)
    expect(screen.getByLabelText('Aktifkan ulang alert BTCUSD')).toBeTruthy()
    expect(screen.getByLabelText('Hapus alert BTCUSD')).toBeTruthy()
  })

  it('akun tidak dipantau → peringatan dan status "Tidak dipantau"', () => {
    render(<AlertsTab {...tabProps} monitored={false} alerts={[row()]} reload={vi.fn()} />)
    expect(screen.getByText('Tidak dipantau')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/Akun tidak dipantau/)
  })
})

describe('notify.ts', () => {
  const sub = { endpoint: 'https://push.example/1', keys: { p256dh: 'P', auth: 'A' } }
  const mkEnv = (over: Partial<PushEnv> = {}): { env: PushEnv; subscribe: ReturnType<typeof vi.fn>; unsub: ReturnType<typeof vi.fn> } => {
    const subscribe = vi.fn(async () => ({ toJSON: () => sub, unsubscribe: async () => true }))
    const unsub = vi.fn(async () => true)
    const pm = { subscribe, getSubscription: async () => ({ endpoint: sub.endpoint, unsubscribe: unsub }) }
    const reg = { pushManager: pm }
    return {
      subscribe, unsub,
      env: { isSecureContext: true, hasPushManager: true, requestPermission: async () => 'granted', userAgent: 'Mozilla Chrome/120 Android',
             serviceWorker: { register: vi.fn(async () => reg), ready: Promise.resolve(reg), getRegistration: async () => reg }, ...over },
    }
  }
  const papi = () => ({ key: vi.fn(async () => ({ public_key: 'AQAB' })), subscribe: vi.fn(async () => ({})),
                        unsubscribe: vi.fn(async () => ({})), test: vi.fn(async () => ({ sent_to: 1 })) })

  it('konteks tidak aman → pesan tanpa error; tanpa dukungan → pesan lain', async () => {
    const a = papi()
    expect(pushSupport(mkEnv({ isSecureContext: false }).env)).toBe('insecure')
    expect((await enablePush(a, mkEnv({ isSecureContext: false }).env)).message).toBe(INSECURE_TEXT)
    expect((await enablePush(a, mkEnv({ hasPushManager: false }).env)).message).toBe(UNSUPPORTED_TEXT)
    expect(a.key).not.toHaveBeenCalled()
  })

  it('konteks aman → daftar SW, minta izin, subscribe dengan kunci server, POST langganan berlabel', async () => {
    const a = papi()
    const { env, subscribe } = mkEnv()
    const r = await enablePush(a, env)
    expect(r.ok).toBe(true)
    expect(env.serviceWorker!.register).toHaveBeenCalledWith('/sw.js')
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true, applicationServerKey: expect.any(Uint8Array) }))
    expect(a.subscribe).toHaveBeenCalledWith({ endpoint: sub.endpoint, keys: sub.keys, label: 'Chrome · Android' })
  })

  it('izin ditolak → tidak subscribe; matikan → DELETE + unsubscribe', async () => {
    const a = papi()
    const denied = mkEnv({ requestPermission: async () => 'denied' })
    expect((await enablePush(a, denied.env)).ok).toBe(false)
    expect(denied.subscribe).not.toHaveBeenCalled()
    const { env, unsub } = mkEnv()
    expect((await disablePush(a, env)).ok).toBe(true)
    expect(a.unsubscribe).toHaveBeenCalledWith(sub.endpoint)
    expect(unsub).toHaveBeenCalled()
  })

  it('label perangkat', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537')).toBe('Chrome · Windows')
  })
})
