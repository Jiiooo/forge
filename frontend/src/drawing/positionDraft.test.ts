import { describe, expect, it } from 'vitest'
import { draftFromPosition, orderTypeFor } from './positionDraft'

const pts = (e: number, s: number, t: number) => [{ t: 1, p: e }, { t: 1, p: s }, { t: 2, p: t }]

describe('Long/Short → draf order', () => {
  // bid 100.00, ask 100.10 (spread 0.10)
  it('entry dalam jarak spread dari harga → market', () => {
    expect(orderTypeFor('buy', 100.15, 100, 100.1)).toBe('market')
    expect(orderTypeFor('sell', 99.95, 100, 100.1)).toBe('market')
  })
  it('buy di bawah harga → limit, di atas → stop', () => {
    expect(orderTypeFor('buy', 99, 100, 100.1)).toBe('limit')
    expect(orderTypeFor('buy', 101, 100, 100.1)).toBe('stop')
  })
  it('sell di atas harga → limit, di bawah → stop', () => {
    expect(orderTypeFor('sell', 101, 100, 100.1)).toBe('limit')
    expect(orderTypeFor('sell', 99, 100, 100.1)).toBe('stop')
  })
  it('draf memakai SL/TP dari gambar, harga dibulatkan ke digit simbol', () => {
    const r = draftFromPosition({ tool: 'long', points: pts(99.0004, 98.5, 100.9996) }, 0.05, 100, 100.1, 2)
    expect(r.draft).toEqual({ side: 'buy', type: 'limit', volume: 0.05, price: 99, sl: 98.5, tp: 101 })
  })
  it('market tidak membawa harga', () => {
    const r = draftFromPosition({ tool: 'short', points: pts(100, 101, 98) }, 0.01, 100, 100.1, 2)
    expect(r.draft).toMatchObject({ side: 'sell', type: 'market', price: undefined, sl: 101, tp: 98 })
  })
  it('sisi salah atau gambar belum lengkap → tanpa draf', () => {
    expect(draftFromPosition({ tool: 'long', points: pts(100, 101, 102) }, 0.01, 100, 100.1, 2).draft).toBeNull()
    expect(draftFromPosition({ tool: 'short', points: pts(100, 99, 98) }, 0.01, 100, 100.1, 2).error).toMatch(/sisi/)
    expect(draftFromPosition({ tool: 'long', points: pts(100, 99, 101).slice(0, 2) }, 0.01, 100, 100.1, 2).draft).toBeNull()
  })
})
