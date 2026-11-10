import { describe, expect, it } from 'vitest'
import { barCloseMs, formatCountdown, updateSkew } from './candleTimer'

const T = Date.UTC(2026, 10, 10, 12, 0, 0)

describe('barCloseMs', () => {
  it('M1..H4 = +tf', () => {
    expect(barCloseMs(T, 'M1')).toBe(T + 60_000)
    expect(barCloseMs(T, 'M5')).toBe(T + 300_000)
    expect(barCloseMs(T, 'M15')).toBe(T + 900_000)
    expect(barCloseMs(T, 'M30')).toBe(T + 1_800_000)
    expect(barCloseMs(T, 'H1')).toBe(T + 3_600_000)
    expect(barCloseMs(T, 'H4')).toBe(T + 14_400_000)
  })
  it('D1 dan W1', () => {
    expect(barCloseMs(T, 'D1')).toBe(T + 86_400_000)
    expect(barCloseMs(T, 'W1')).toBe(T + 7 * 86_400_000)
  })
  it('MN1 = awal bulan berikutnya, termasuk 31 Des dan Feb kabisat', () => {
    expect(barCloseMs(Date.UTC(2026, 11, 1), 'MN1')).toBe(Date.UTC(2027, 0, 1))
    expect(barCloseMs(Date.UTC(2028, 1, 1), 'MN1')).toBe(Date.UTC(2028, 2, 1))   // 29 Feb 2028
    expect(barCloseMs(Date.UTC(2026, 11, 31, 23), 'MN1')).toBe(Date.UTC(2027, 0, 1))
  })
})

describe('formatCountdown', () => {
  it('format per rentang', () => {
    expect(formatCountdown(59_000, 'M1')).toBe('00:59')
    expect(formatCountdown(1_000, 'M1')).toBe('00:01')
    expect(formatCountdown(3_600_000, 'H1')).toBe('01:00:00')
    expect(formatCountdown(3_599_000, 'H1')).toBe('59:59')
    expect(formatCountdown(86_400_000 + 3_600_000 * 2 + 60_000 * 5, 'D1')).toBe('1d 02:05')
    expect(formatCountdown(5 * 3_600_000, 'D1')).toBe('05:00:00')
    expect(formatCountdown(5 * 3_600_000, 'W1')).toBe('0d 05:00')
  })
  it('≤0 → null', () => {
    expect(formatCountdown(0, 'M1')).toBeNull()
    expect(formatCountdown(-5, 'M1')).toBeNull()
    expect(formatCountdown(NaN, 'M1')).toBeNull()
  })
})

describe('updateSkew', () => {
  it('sampel pertama langsung dipakai, lalu EMA 0.9/0.1', () => {
    expect(updateSkew(null, 4000)).toBe(4000)
    expect(updateSkew(4000, 0)).toBeCloseTo(3600)
  })
  it('sampel di luar ±60 dtk diabaikan', () => {
    expect(updateSkew(100, 61_000)).toBe(100)
    expect(updateSkew(null, -61_000)).toBeNull()
    expect(updateSkew(100, NaN)).toBe(100)
  })
})
