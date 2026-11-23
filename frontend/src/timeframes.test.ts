import { describe, expect, it } from 'vitest'
import doc from '../../shared/timeframes.json'
import { DEFAULT_FAVORITES, TF_GROUPS, TIMEFRAMES, isTf, parseTfShortcut, tfLabel, tfMs, tfPeriod } from './timeframes'
import { barCloseMs } from './chart/candleTimer'
import { ReplayController } from './replay/controller'

const OFFICIAL = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M10', 'M12', 'M15', 'M20', 'M30', 'H1', 'H2', 'H3', 'H4', 'H6', 'H8', 'H12', 'D1', 'W1', 'MN1']

describe('timeframes (T17-1)', () => {
  it('21 TF resmi dari satu sumber JSON, urut', () => {
    expect([...TIMEFRAMES]).toEqual(OFFICIAL)
    expect(doc.timeframes.map((r) => r.name)).toEqual(OFFICIAL)
    expect(TF_GROUPS.map((g) => g.group)).toEqual(['Menit', 'Jam', 'Hari'])
    expect(TF_GROUPS.flatMap((g) => g.tfs)).toEqual(OFFICIAL)
    expect(DEFAULT_FAVORITES.length).toBe(9)
  })
  it('durasi, label, periode', () => {
    expect(tfMs('M2')).toBe(120_000)
    expect(tfMs('H12')).toBe(43_200_000)
    expect(tfMs('W1')).toBe(604_800_000)
    expect(isTf('H6')).toBe(true)
    expect(isTf('M7')).toBe(false)
    expect(tfLabel('H4')).toBe('4 jam')
    expect(tfPeriod('M45')).toEqual({ type: 'minute', span: 45 })
    expect(tfPeriod('H6')).toEqual({ type: 'hour', span: 6 })
    expect(tfPeriod('MN1')).toEqual({ type: 'month', span: 1 })
  })
  it('pintasan angka+huruf', () => {
    expect(parseTfShortcut('2h')).toBe('H2')
    expect(parseTfShortcut('15m')).toBe('M15')
    expect(parseTfShortcut('1d')).toBe('D1')
    expect(parseTfShortcut('7m')).toBeNull()
    expect(parseTfShortcut('x')).toBeNull()
  })
  it('timer candle: semua TF, termasuk D1/W1/MN1 dan TF baru', () => {
    const T = Date.UTC(2026, 0, 5)
    expect(barCloseMs(T, 'H6')).toBe(T + 6 * 3_600_000)
    expect(barCloseMs(T, 'M2')).toBe(T + 120_000)
    expect(barCloseMs(T, 'D1')).toBe(T + 86_400_000)
    expect(barCloseMs(T, 'W1')).toBe(T + 7 * 86_400_000)
    expect(barCloseMs(Date.UTC(2026, 1, 1), 'MN1')).toBe(Date.UTC(2026, 2, 1))
  })
  it('replay canServe: hanya TF yang habis dibagi base', () => {
    const r = new ReplayController(async () => [], { set: () => 0, clear: () => {} } as never) as unknown as { canServe(tf: string): boolean; active: boolean; baseTf: string }
    r.active = true
    r.baseTf = 'M3'
    expect(r.canServe('M6')).toBe(true)
    expect(r.canServe('H1')).toBe(true)
    expect(r.canServe('M5')).toBe(false)   // 5 menit bukan kelipatan 3
    expect(r.canServe('M3')).toBe(true)
    expect(r.canServe('M1')).toBe(false)
    expect(r.canServe('W1')).toBe(true)
  })
})
