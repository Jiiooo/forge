// T14-3: alert_fired → notifikasi Windows hanya di aplikasi desktop dengan izin granted.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { showDesktopAlert } from './notify'
import { SnapshotMenu } from '../chart/SnapshotMenu'

const ev = { id: 'a1', account_id: 'x', symbol: 'XAUUSD', price: 2000.5, message: 'tembus', fired_at: 1 }
let show: ReturnType<typeof vi.fn>
const setPerm = (p: string) => vi.stubGlobal('Notification', { permission: p })
const setDesktop = (on: boolean) => { if (on) (window as any).__TAURI_INTERNALS__ = {}; else delete (window as any).__TAURI_INTERNALS__ }

beforeEach(() => {
  show = vi.fn(async () => {})
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ showNotification: show }) } })
})
afterEach(() => { cleanup(); setDesktop(false); vi.unstubAllGlobals() })

describe('showDesktopAlert', () => {
  it('desktop + granted → showNotification sekali dengan tag id alert', async () => {
    setDesktop(true); setPerm('granted')
    showDesktopAlert(ev); await Promise.resolve(); await Promise.resolve()
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][1].tag).toBe('alert-a1')
    expect(show.mock.calls[0][0]).toContain('XAUUSD')
  })
  it('browser biasa → tidak dipanggil', async () => {
    setDesktop(false); setPerm('granted')
    showDesktopAlert(ev); await Promise.resolve(); await Promise.resolve()
    expect(show).not.toHaveBeenCalled()
  })
  it('desktop + denied → tidak dipanggil', async () => {
    setDesktop(true); setPerm('denied')
    showDesktopAlert(ev); await Promise.resolve(); await Promise.resolve()
    expect(show).not.toHaveBeenCalled()
  })
})

describe('SnapshotMenu di desktop', () => {
  const open = async () => { const { fireEvent } = await import('@testing-library/react'); fireEvent.click(screen.getByLabelText('Snapshot chart')) }
  it('browser: ada "Buka di tab baru"', async () => {
    render(<SnapshotMenu info={() => null} />); await open()
    expect(screen.queryByText('Buka di tab baru')).not.toBeNull()
  })
  it('desktop: "Buka di tab baru" disembunyikan', async () => {
    setDesktop(true)
    render(<SnapshotMenu info={() => null} />); await open()
    expect(screen.queryByText('Buka di tab baru')).toBeNull()
    expect(screen.queryByText('Unduh PNG')).not.toBeNull()
  })
})
