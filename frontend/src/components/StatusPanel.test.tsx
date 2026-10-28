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

describe('StatusPanel kunci real (T7A-5)', () => {
  const real = (keys: Account['real_trading']): Account => ({ ...acc('r1'), trade_mode: 'real', real_trading: keys })
  const hr: Health = { ...h('r1', 'HEALTHY'), trade_mode: 'real' }

  it('akun real terkunci menampilkan kunci yang kurang dan tombol Izinkan', () => {
    const onAllow = vi.fn()
    render(<StatusPanel accounts={[real({ server_allowed: false, account_enabled: false, identity_ok: false })]}
                        health={{ r1: hr }} onRetry={() => {}} onAllowReal={onAllow} onDisableReal={() => {}} />)
    expect(screen.getByTestId('keys-r1').textContent).toContain('kunci server')
    fireEvent.click(screen.getByText('Izinkan trading real'))
    expect(onAllow).toHaveBeenCalled()
  })

  it('akun real diizinkan menampilkan Matikan; akun demo tanpa baris kunci', () => {
    const onOff = vi.fn()
    render(<StatusPanel accounts={[real({ server_allowed: true, account_enabled: true, identity_ok: true }), acc('d1')]}
                        health={{ r1: hr, d1: h('d1', 'HEALTHY') }} onRetry={() => {}} onAllowReal={() => {}} onDisableReal={onOff} />)
    expect(screen.getByTestId('keys-r1').textContent).toContain('diizinkan')
    fireEvent.click(screen.getByText('Matikan trading real'))
    expect(onOff).toHaveBeenCalled()
    expect(screen.queryByTestId('keys-d1')).toBeNull()
  })
})
