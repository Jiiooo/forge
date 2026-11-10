import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveTheme, useApplyTheme } from './theme'
import type { ThemePref } from './store'
import { chartStyles } from './components/LiveChart'

function mockMatch(light: boolean) {
  const listeners = new Set<() => void>()
  const mq = {
    get matches() { return light },
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }
  window.matchMedia = vi.fn().mockReturnValue(mq) as never
  return { flip: () => { light = !light; listeners.forEach((f) => f()) } }
}

function Probe({ pref }: { pref: ThemePref }) { useApplyTheme(pref); return null }

afterEach(() => { document.documentElement.removeAttribute('data-theme') })

describe('tema', () => {
  it('pilihan eksplisit menimpa sistem', () => {
    mockMatch(true)
    expect(resolveTheme('dark')).toBe('dark')
    expect(resolveTheme('light')).toBe('light')
    expect(resolveTheme('system')).toBe('light')
  })

  it('menulis data-theme dan meta theme-color', () => {
    mockMatch(false)
    document.head.innerHTML = '<meta name="theme-color" content="#000">'
    const { rerender } = render(<Probe pref="light" />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#ffffff')
    rerender(<Probe pref="dark" />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#131722')
  })

  it('system mengikuti perubahan tema sistem', () => {
    const m = mockMatch(false)
    render(<Probe pref="system" />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    act(() => m.flip())
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('chartStyles berbeda per tema', () => {
    expect(chartStyles('dark').xAxis.tickText.color).not.toBe(chartStyles('light').xAxis.tickText.color)
    expect(chartStyles('light').grid.horizontal.color).toBe('#eef0f6')
  })
})
