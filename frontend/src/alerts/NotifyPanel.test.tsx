// Tombol "Aktifkan notifikasi" (temuan G1): menunggu izin, panduan setelah 15 dtk, panduan saat ditolak.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../api', () => ({
  api: { push: { key: vi.fn(async () => ({ public_key: 'AQAB' })), subscribe: vi.fn(async () => ({})), unsubscribe: vi.fn(), test: vi.fn() } },
  ApiError: class extends Error {},
}))

import { NotifyPanel } from './AlertsTab'
import { PENDING_TEXT, PERMISSION_HELP, PERMISSION_TIMEOUT_MS, type PushEnv } from './notify'

const mkEnv = (over: Partial<PushEnv> = {}): PushEnv => {
  const reg = { pushManager: { subscribe: vi.fn(async () => ({ toJSON: () => ({ endpoint: 'e', keys: { p256dh: 'a', auth: 'b' } }), unsubscribe: async () => true })), getSubscription: async () => null } }
  return { isSecureContext: true, hasPushManager: true, userAgent: 'Chrome/120 Android', permission: () => 'default',
           requestPermission: async () => 'granted',
           serviceWorker: { register: vi.fn(async () => reg), ready: Promise.resolve(reg), getRegistration: async () => reg }, ...over }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('NotifyPanel tombol aktifkan', () => {
  it('menunggu izin → status "Menunggu izin…" lalu panduan setelah 15 dtk', async () => {
    const env = mkEnv({ requestPermission: () => new Promise<string>(() => {}) })
    render(<NotifyPanel env={env} />)
    await act(async () => { fireEvent.click(screen.getByText('Aktifkan notifikasi')) })
    expect(screen.getByText(PENDING_TEXT)).toBeTruthy()
    expect(screen.queryByText(PERMISSION_HELP)).toBeNull()
    await act(async () => { vi.advanceTimersByTime(PERMISSION_TIMEOUT_MS + 10) })
    expect(screen.getByText(PERMISSION_HELP)).toBeTruthy()
  })

  it('izin sudah denied → panduan langsung tanpa meminta izin', async () => {
    const requestPermission = vi.fn(async () => 'denied')
    render(<NotifyPanel env={mkEnv({ permission: () => 'denied', requestPermission })} />)
    await act(async () => { fireEvent.click(screen.getByText('Aktifkan notifikasi')) })
    expect(screen.getByText(PERMISSION_HELP)).toBeTruthy()
    expect(requestPermission).not.toHaveBeenCalled()
  })

  it('izin ditolak saat dialog → panduan muncul', async () => {
    let perm = 'default'
    render(<NotifyPanel env={mkEnv({ permission: () => perm, requestPermission: async () => { perm = 'denied'; return 'denied' } })} />)
    await act(async () => { fireEvent.click(screen.getByText('Aktifkan notifikasi')) })
    expect(screen.getByText(PERMISSION_HELP)).toBeTruthy()
  })
})
