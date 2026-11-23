import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { Topbar } from './Topbar'

function Harness(props: React.ComponentProps<typeof Topbar>) {
  const [open, setOpen] = useState(false)
  return <Topbar {...props} settingsOpen={open} onSettingsOpen={setOpen} />
}

function setup(over: Partial<React.ComponentProps<typeof Topbar>> = {}) {
  const props: React.ComponentProps<typeof Topbar> = {
    accounts: [{ id: 'a1', broker: 'Exness', login: 1 } as never], health: {}, accountId: 'a1', onAccount: vi.fn(),
    symbolLabel: 'XAUUSD', onOpenSymbol: vi.fn(), tf: 'M15', onTf: vi.fn(), tfFavs: ['M1', 'M5', 'M15', 'H1'], onToggleTfFav: vi.fn(), chartType: 'candle_solid', onChartType: vi.fn(), chartTypeFavs: [], onToggleChartTypeFav: vi.fn(), snapshotInfo: () => null,
    onOpenIndicators: vi.fn(), onAlert: vi.fn(), replayOn: false, onReplay: vi.fn(), onOpenSymbolMap: vi.fn(), onOpenChartSettings: vi.fn(),
    theme: 'system', onTheme: vi.fn(), candleTimer: true, onCandleTimer: vi.fn(), onLogout: vi.fn(),
    settingsOpen: false, onSettingsOpen: vi.fn(), focusOn: false, onFocus: vi.fn(), ...over,
  }
  render(<Harness {...props} />)
  return props
}

afterEach(cleanup)

describe('menu pengaturan di Topbar', () => {
  it('tertutup di awal; tombol membuka menu dengan Tema, Peta simbol, Keluar', () => {
    setup()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.getByRole('menuitemradio', { name: 'Sistem' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('menuitem', { name: 'Peta simbol' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Keluar' })).toBeTruthy()
  })

  it('memilih tema memanggil onTheme; Peta simbol dan Keluar menutup menu', () => {
    const p = setup()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Terang' }))
    expect(p.onTheme).toHaveBeenCalledWith('light')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Peta simbol' }))
    expect(p.onOpenSymbolMap).toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pengaturan chart…' }))
    expect(p.onOpenChartSettings).toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Keluar' }))
    expect(p.onLogout).toHaveBeenCalled()
  })

  it('Esc dan klik di luar menutup; panah memindah fokus', () => {
    setup()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    const first = screen.getByRole('menuitemradio', { name: 'Sistem' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Gelap' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('item Timer candle: menuitemcheckbox, aria-checked ikut prefs, klik membalik nilai', () => {
    const p = setup()
    fireEvent.click(screen.getByLabelText('Pengaturan'))
    const item = screen.getByRole('menuitemcheckbox', { name: 'Timer candle' })
    expect(item.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(item)
    expect(p.onCandleTimer).toHaveBeenCalledWith(false)
  })

  it('TF kontrol segmen: tombol aktif aria-pressed dan klik memanggil onTf', () => {
    const p = setup()
    expect(screen.getByRole('button', { name: 'M15' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'H1' }))
    expect(p.onTf).toHaveBeenCalledWith('H1')
  })
})
