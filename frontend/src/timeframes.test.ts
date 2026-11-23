import { describe, expect, it } from 'vitest'
import doc from '../../shared/timeframes.json'
import { DEFAULT_FAVORITES, TF_GROUPS, TIMEFRAMES, describeCustom, isTf, parseCustom, makeCustomTf, parseTfShortcut, tfLabel, tfMs, tfPeriod } from './timeframes'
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
    expect(isTf('M7')).toBe(true)      // TF kustom sah (T17-2)
    expect(isTf('M60')).toBe(false)
    expect(tfLabel('H4')).toBe('4 jam')
    expect(tfPeriod('M45')).toEqual({ type: 'minute', span: 45 })
    expect(tfPeriod('H6')).toEqual({ type: 'hour', span: 6 })
    expect(tfPeriod('MN1')).toEqual({ type: 'month', span: 1 })
  })
  it('pintasan angka+huruf', () => {
    expect(parseTfShortcut('2h')).toBe('H2')
    expect(parseTfShortcut('15m')).toBe('M15')
    expect(parseTfShortcut('1d')).toBe('D1')
    expect(parseTfShortcut('7m')).toBe('M7')
    expect(parseTfShortcut('45m')).toBe('M45')
    expect(parseTfShortcut('60m')).toBeNull()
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

describe('TF kustom (T17-2)', () => {
  it('parser sama dengan backend: batas dan duplikat TF resmi', () => {
    expect(parseCustom('M45')).toEqual({ unit: 'M', n: 45 })
    expect(parseCustom('D7')).toEqual({ unit: 'D', n: 7 })
    for (const bad of ['M1', 'M60', 'M120', 'M1440', 'M0', 'M07', 'H24', 'H0', 'D1', 'D8', 'W2', 'm45', 'M4.5', '', 'M', null, 45]) {
      expect(parseCustom(bad), String(bad)).toBeNull()
    }
    expect(tfMs('M45')).toBe(45 * 60_000)
    expect(tfMs('H5')).toBe(5 * 3_600_000)
    expect(tfMs('D2')).toBe(2 * 86_400_000)
    expect(tfLabel('H5')).toBe('5 jam')
    expect(tfPeriod('D2')).toEqual({ type: 'day', span: 2 })
    expect(makeCustomTf('M', 45)).toBe('M45')
    expect(makeCustomTf('M', 60)).toBeNull()
  })
  it('describeCustom: pratinjau dan pesan ramah', () => {
    expect(describeCustom('M', '45')).toEqual({ tf: 'M45', preview: '1 candle = 45 menit', error: '' })
    expect(describeCustom('H', ' 5 ').tf).toBe('H5')
    expect(describeCustom('M', '')).toEqual({ tf: null, preview: '', error: '' })
    expect(describeCustom('M', '2000').error).toContain('1 sampai 1439')
    expect(describeCustom('H', '24').error).toContain('1 sampai 23')
    expect(describeCustom('D', '1').error).toContain('2 sampai 7')
    expect(describeCustom('M', '4.5').tf).toBeNull()
    expect(describeCustom('M', '120').error).toContain('H2')        // sama dengan TF resmi
    expect(describeCustom('M', '15').tf).toBe('M15')                 // sudah ada di daftar
  })
})
