import { describe, expect, it } from 'vitest'
import type { Command, SymbolSpec } from '../api'
import { blockingCommand, upsert } from './useTrading'
import { parseNum, roundLot, validateDraft } from './validate'

const SPEC: SymbolSpec = {
  name: 'XAUUSD', digits: 2, point: 0.01, volume_min: 0.01, volume_max: 100, volume_step: 0.01, trade_stops_level: 10,
  trade_contract_size: 100, filling_mode: 2, bid: 4180, ask: 4180.3,
}
const BID = 4180, ASK = 4180.3

describe('roundLot', () => {
  it('membulatkan ke step dan menjepit min/max', () => {
    expect(roundLot(0.016, SPEC)).toBe(0.02)
    expect(roundLot(0.001, SPEC)).toBe(0.01)
    expect(roundLot(1000, SPEC)).toBe(100)
    expect(roundLot(0.1 + 0.2, SPEC)).toBe(0.3)
    expect(roundLot(NaN, SPEC)).toBe(0.01)
    expect(roundLot(1.26, { volume_min: 0.1, volume_max: 50, volume_step: 0.1 })).toBe(1.3)
  })
})

describe('validateDraft (sama dengan orders.validate di backend)', () => {
  it('market buy valid', () => {
    expect(validateDraft({ side: 'buy', type: 'market', volume: 0.1, sl: 4100, tp: 4300 }, SPEC, BID, ASK, 1)).toBeNull()
  })
  it.each([
    [{ side: 'buy', type: 'market', volume: 0.015 }, 'kelipatan'],
    [{ side: 'buy', type: 'market', volume: 2 }, 'batas akun'],
    [{ side: 'buy', type: 'market', volume: 0 }, 'positif'],
    [{ side: 'buy', type: 'market', volume: 0.1, sl: 4200 }, 'SL'],
    [{ side: 'buy', type: 'market', volume: 0.1, sl: 4179.95 }, 'SL'],      // < 10 point dari bid
    [{ side: 'sell', type: 'market', volume: 0.1, tp: 4300 }, 'TP'],
    [{ side: 'buy', type: 'limit', volume: 0.1, price: 4200 }, 'sisi yang salah'],
    [{ side: 'sell', type: 'stop', volume: 0.1, price: 4200 }, 'sisi yang salah'],
    [{ side: 'buy', type: 'stop', volume: 0.1 }, 'Harga order'],
  ] as const)('%o → %s', (d, msg) => {
    expect(validateDraft(d, SPEC, BID, ASK, 1)).toContain(msg)
  })
  it('pending di sisi benar valid', () => {
    expect(validateDraft({ side: 'buy', type: 'limit', volume: 0.1, price: 4150, sl: 4100 }, SPEC, BID, ASK, 1)).toBeNull()
    expect(validateDraft({ side: 'sell', type: 'stop', volume: 0.1, price: 4150, sl: 4200 }, SPEC, BID, ASK, 1)).toBeNull()
  })
  it('tanpa harga → error', () => {
    expect(validateDraft({ side: 'buy', type: 'market', volume: 0.1 }, SPEC, 0, 0, 1)).toContain('Harga')
  })
})

describe('parseNum', () => {
  it('kosong = undefined, koma desimal diterima, teks = NaN', () => {
    expect(parseNum(' ')).toBeUndefined()
    expect(parseNum('4180,5')).toBe(4180.5)
    expect(parseNum('abc')).toBeNaN()
  })
})

const cmd = (cid: string, status: Command['status'], symbol = 'XAUUSD', created_at = 1): Command => ({
  client_id: cid, account_id: 'ex1', kind: 'open', request: { symbol }, status, created_at, finished_at: null, retcode: null,
  retcode_text: null, order_ticket: null, deal_ticket: null, position_ticket: null, filled_volume: null, candidates: [],
  resolved_by: null,
})

describe('jurnal di memori', () => {
  it('upsert mengganti perintah yang sama dan menyisipkan yang baru urut terbaru', () => {
    const list = upsert([cmd('a', 'SENDING', 'XAUUSD', 1)], cmd('b', 'QUEUED', 'XAUUSD', 2))
    expect(list.map((c) => c.client_id)).toEqual(['b', 'a'])
    expect(upsert(list, cmd('a', 'FILLED', 'XAUUSD', 1)).find((c) => c.client_id === 'a')!.status).toBe('FILLED')
  })
  it('kirim ulang diblok selama ada SENDING/UNKNOWN untuk simbol yang sama', () => {
    expect(blockingCommand([cmd('a', 'UNKNOWN')], 'XAUUSD')?.client_id).toBe('a')
    expect(blockingCommand([cmd('a', 'UNKNOWN', 'EURUSD')], 'XAUUSD')).toBeUndefined()
    expect(blockingCommand([cmd('a', 'FILLED')], 'XAUUSD')).toBeUndefined()
  })
})
