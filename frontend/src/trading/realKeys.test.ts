import { describe, expect, it } from 'vitest'
import { missingKeys, tradeUnlocked } from './realKeys'

const K = (server_allowed: boolean, account_enabled: boolean, identity_ok: boolean) => ({ server_allowed, account_enabled, identity_ok })

describe('tradeUnlocked', () => {
  it('demo selalu boleh', () => {
    expect(tradeUnlocked('demo', undefined)).toBe(true)
    expect(tradeUnlocked('demo', K(false, false, false))).toBe(true)
  })
  it.each(['real', 'contest'])('%s hanya bila ketiga kondisi kunci 1–2 benar', (mode) => {
    for (const s of [false, true]) for (const a of [false, true]) for (const i of [false, true]) {
      expect(tradeUnlocked(mode, K(s, a, i))).toBe(s && a && i)
    }
    expect(tradeUnlocked(mode, undefined)).toBe(false)
  })
  it('mode tidak dikenal atau kosong tidak boleh', () => {
    expect(tradeUnlocked(null, K(true, true, true))).toBe(false)
    expect(tradeUnlocked('unknown', K(true, true, true))).toBe(false)
  })
  it('missingKeys menyebut kunci yang kurang', () => {
    expect(missingKeys(K(true, true, true))).toEqual([])
    expect(missingKeys(K(false, false, false))).toHaveLength(2)
    expect(missingKeys(K(true, true, false))[0]).toMatch(/identitas/)
  })
})
