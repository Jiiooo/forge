import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Account, AccountState, Health } from '../api'
import { StatusPanel } from './StatusPanel'

afterEach(cleanup)

const h = (id: string, state: AccountState): Health => ({
  type: 'health', account_id: id, state, detail: '', restarts: 2, offset_known: true, trade_mode: 'demo', last_tick_age_ms: 150,
})
const acc = (id: string): Account => ({ id, broker: 'Exness', login: 1, server: 'S', health: h(id, 'HEALTHY') })

describe('StatusPanel', () => {
  it('menampilkan semua akun dan tombol Coba lagi hanya untuk akun yang berhenti', () => {
    const onRetry = vi.fn()
    render(<StatusPanel accounts={[acc('a'), acc('b')]} health={{ a: h('a', 'HEALTHY'), b: h('b', 'FAILED') }} onRetry={onRetry} />)
    expect(screen.getAllByText('150 ms')).toHaveLength(2)
    const buttons = screen.getAllByText('Coba lagi')
    expect(buttons).toHaveLength(1)
    fireEvent.click(buttons[0])
    expect(onRetry).toHaveBeenCalledWith('b')
  })
})
