import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { HealthBadge } from './HealthBadge'
import type { AccountState, Health } from '../api'

const h = (state: AccountState, extra: Partial<Health> = {}): Health => ({
  type: 'health', account_id: 'ex1', state, detail: '', restarts: 0, offset_known: true,
  trade_mode: 'demo', last_tick_age_ms: null, ...extra,
})

describe('HealthBadge', () => {
  it.each([
    ['HEALTHY', 'Terhubung'], ['DEGRADED', 'Terganggu'], ['RESTARTING', 'Memulai ulang'],
    ['NEEDS_LOGIN', 'Perlu login'], ['IDENTITY_MISMATCH', 'Akun tidak cocok'], ['FAILED', 'Gagal'],
    ['STARTING', 'Memulai'],
  ] as [AccountState, string][])('memetakan %s ke label %s', (state, label) => {
    render(<HealthBadge health={h(state)} />)
    expect(screen.getByText(label).getAttribute('data-state')).toBe(state)
  })

  it('tombol Coba lagi hanya untuk status yang menghentikan restart', () => {
    const onRetry = vi.fn()
    const { rerender } = render(<HealthBadge health={h('HEALTHY')} onRetry={onRetry} />)
    expect(screen.queryByText('Coba lagi')).toBeNull()
    rerender(<HealthBadge health={h('FAILED')} onRetry={onRetry} />)
    fireEvent.click(screen.getByText('Coba lagi'))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('menandai akun REAL dan zona waktu yang belum terdeteksi', () => {
    render(<HealthBadge health={h('HEALTHY', { trade_mode: 'real', offset_known: false })} />)
    expect(screen.getByText('REAL')).toBeTruthy()
    expect(screen.getByText('zona waktu belum terdeteksi')).toBeTruthy()
  })
})
