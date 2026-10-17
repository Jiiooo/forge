import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { PendingOrder, Position } from '../api'
import { TradeLineChip } from './TradeLineChip'
import { CONFIRM_TIMEOUT_MS, linesFor, linesKey, modifyRequest, plSign } from './tradeLines'

afterEach(() => { cleanup(); vi.useRealTimers() })

const POS: Position = { ticket: 70, symbol: 'XAUUSD', side: 'buy', volume: 0.1, price_open: 4180, price_current: 4185,
                        sl: 4100, tp: 4300, swap: 0, profit: 50, time_ms: 0, comment: '', magic: 0 }
const ORD: PendingOrder = { ticket: 90, symbol: 'XAUUSD', side: 'sell', type: 'limit', volume: 0.2, price_open: 4250,
                            sl: 4300, tp: 0, time_setup_ms: 0, comment: '', magic: 0 }

describe('linesFor', () => {
  it('entry posisi terkunci (R3-13); SL/TP posisi dan semua garis pending bisa digeser', () => {
    const lines = linesFor([POS], [ORD], 'XAUUSD', 2)
    const by = Object.fromEntries(lines.map((l) => [l.id, l]))
    expect(Object.keys(by)).toEqual(['p70-entry', 'p70-sl', 'p70-tp', 'o90-entry', 'o90-sl'])
    expect(by['p70-entry'].draggable).toBe(false)
    expect([by['p70-sl'], by['p70-tp'], by['o90-entry'], by['o90-sl']].every((l) => l.draggable)).toBe(true)
    expect(by['p70-entry'].label).toBe('BUY 0.1 @ 4180.00')
  })

  it('hanya simbol yang tampil; SL/TP kosong tidak membuat garis', () => {
    expect(linesFor([{ ...POS, symbol: 'EURUSD' }], [], 'XAUUSD', 2)).toEqual([])
    expect(linesFor([{ ...POS, sl: 0, tp: 0 }], [], 'XAUUSD', 2).map((l) => l.kind)).toEqual(['entry'])
  })

  it('kunci geometri tidak berubah karena P/L, berubah bila harga garis berubah', () => {
    const a = linesKey(linesFor([POS], [], 'XAUUSD', 2))
    expect(linesKey(linesFor([{ ...POS, profit: 99, price_current: 4190 }], [], 'XAUUSD', 2))).toBe(a)
    expect(linesKey(linesFor([{ ...POS, sl: 4110 }], [], 'XAUUSD', 2))).not.toBe(a)
  })
})

describe('modifyRequest', () => {
  const lines = linesFor([POS], [ORD], 'XAUUSD', 2)
  const get = (id: string) => lines.find((l) => l.id === id)!

  it('SL posisi → modify_sltp, TP lama dipertahankan', () => {
    expect(modifyRequest(get('p70-sl'), 4120, [POS], [ORD])).toEqual({
      kind: 'modify_sltp', request: { symbol: 'XAUUSD', side: 'buy', ticket: 70, sl: 4120, tp: 4300 } })
  })
  it('entry pending → modify_pending dengan SL/TP lama', () => {
    expect(modifyRequest(get('o90-entry'), 4260, [POS], [ORD])).toEqual({
      kind: 'modify_pending', request: { symbol: 'XAUUSD', side: 'sell', ticket: 90, price: 4260, sl: 4300, tp: 0 } })
  })
  it('entry posisi tidak pernah menghasilkan request; posisi yang hilang juga tidak', () => {
    expect(modifyRequest(get('p70-entry'), 4170, [POS], [ORD])).toBeNull()
    expect(modifyRequest(get('p70-sl'), 4120, [], [ORD])).toBeNull()
  })
})

describe('plSign', () => {
  it('untung searah posisi, rugi berlawanan', () => {
    expect(plSign('buy', 4180, 4100)).toBe(-1)
    expect(plSign('buy', 4180, 4300)).toBe(1)
    expect(plSign('sell', 4180, 4100)).toBe(1)
    expect(plSign('sell', 4180, 4180)).toBe(0)
  })
})

describe('TradeLineChip', () => {
  const move = { line: linesFor([POS], [], 'XAUUSD', 2)[1], price: 4120.5, y: 100, pl: '−59,50 USD' }

  it('✓ memanggil konfirmasi sekali; ✕ membatalkan', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<TradeLineChip move={move} digits={2} busy={false} error="" onConfirm={onConfirm} onCancel={onCancel} />)
    expect(screen.getByRole('dialog').textContent).toContain('SL #70 → 4120.50')
    expect(screen.getByRole('dialog').textContent).toContain('−59,50 USD')
    fireEvent.click(screen.getByLabelText('Konfirmasi ubah'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText('Batalkan ubah'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('tanpa ✓ dalam 10 dtk dibatalkan otomatis', () => {
    vi.useFakeTimers()
    const onCancel = vi.fn()
    render(<TradeLineChip move={move} digits={2} busy={false} error="" onConfirm={() => {}} onCancel={onCancel} />)
    act(() => { vi.advanceTimersByTime(CONFIRM_TIMEOUT_MS - 500) })
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog').textContent).toContain('1 dtk')
    act(() => { vi.advanceTimersByTime(600) })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('selama mengirim: tombol terkunci dan tidak ada batas waktu', () => {
    vi.useFakeTimers()
    const onCancel = vi.fn()
    render(<TradeLineChip move={move} digits={2} busy error="" onConfirm={() => {}} onCancel={onCancel} />)
    expect((screen.getByLabelText('Konfirmasi ubah') as HTMLButtonElement).disabled).toBe(true)
    act(() => { vi.advanceTimersByTime(CONFIRM_TIMEOUT_MS * 2) })
    expect(onCancel).not.toHaveBeenCalled()
  })
})
