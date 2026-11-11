import { describe, expect, it } from 'vitest'
import { chartStyles } from '../components/LiveChart'
import {
  backgroundCss, extraSettings, mergeStyles, normalizeChartSettings, normalizeTemplates, splitColor, watermarkText, withOpacity,
} from './chartSettings'

describe('normalizeChartSettings (E5)', () => {
  it('membuang nilai tidak valid tanpa error', () => {
    const s = normalizeChartSettings({
      prevClose: 'ya', body: { on: false, up: 'merah', down: '#abc' }, precision: 12, timezone: 'Bukan/Zona',
      scale: { fontSize: 30, textColor: '#12345' }, yPos: 'tengah', yType: 'log', watermark: { on: true, text: 'x'.repeat(50) },
      gridH: { style: 'dotted', color: '#ff000080' },
    })
    expect(s).toEqual({ body: { on: false, down: '#abc' }, gridH: { color: '#ff000080' }, watermark: { on: true } })
  })
  it('menerima nilai valid', () => {
    const s = normalizeChartSettings({ precision: 3, timezone: 'Asia/Jakarta', scale: { fontSize: 14 }, yType: 'percentage', yPos: 'left', lastLine: false })
    expect(s).toEqual({ precision: 3, timezone: 'Asia/Jakarta', scale: { fontSize: 14 }, yType: 'percentage', yPos: 'left', lastLine: false })
  })
  it('bukan objek → kosong', () => {
    expect(normalizeChartSettings(null)).toEqual({})
    expect(normalizeChartSettings('x')).toEqual({})
    expect(normalizeChartSettings([1])).toEqual({})
  })
  it('template: nama ganda/kosong dibuang, maksimal 20', () => {
    const raw = [{ name: 'a', settings: { prevClose: true } }, { name: 'a', settings: {} }, { name: '  ', settings: {} }, 5,
      ...Array.from({ length: 30 }, (_, i) => ({ name: `t${i}`, settings: {} }))]
    const t = normalizeTemplates(raw)
    expect(t).toHaveLength(20)
    expect(t[0]).toEqual({ name: 'a', settings: { prevClose: true } })
  })
})

describe('mergeStyles (E1)', () => {
  it('tanpa override sama dengan palet tema pada kunci yang dikendalikan', () => {
    const base = chartStyles('dark')
    const m = mergeStyles(base, {})
    expect(m.candle.bar).toMatchObject({ upColor: base.candle.bar.upColor, compareRule: 'current_open' })
    expect(m.grid.horizontal.color).toBe(base.grid.horizontal.color)
    expect(m.xAxis.tickText.color).toBe(base.xAxis.tickText.color)
    expect(m.candle.priceMark.last.line.show).toBe(true)
  })
  it('override menang, nilai kosong ikut tema saat tema berganti', () => {
    const s = normalizeChartSettings({ body: { up: '#00ff00' }, gridH: { color: '#111111' } })
    const dark = mergeStyles(chartStyles('dark'), s)
    const light = mergeStyles(chartStyles('light'), s)
    expect(dark.candle.bar.upColor).toBe('#00ff00')
    expect(light.candle.bar.upColor).toBe('#00ff00')
    expect(dark.grid.horizontal.color).toBe('#111111')
    expect(dark.grid.vertical.color).toBe(chartStyles('dark').grid.vertical.color)
    expect(light.grid.vertical.color).toBe(chartStyles('light').grid.vertical.color)
    expect(dark.candle.bar.downColor).toBe(chartStyles('dark').candle.bar.downColor)
  })
  it('centang mati → transparan; label harga terakhir ikut warna Body', () => {
    const m = mergeStyles(chartStyles('dark'), { border: { on: false }, wick: { on: false }, body: { up: '#00ff00', down: '#ff00ff' } })
    expect(m.candle.bar.upBorderColor).toBe('transparent')
    expect(m.candle.bar.downWickColor).toBe('transparent')
    expect(m.candle.priceMark.last.upColor).toBe('#00ff00')
    expect(m.candle.priceMark.last.downColor).toBe('#ff00ff')
  })
  it('compareRule, skala, crosshair, label/garis harga', () => {
    const m = mergeStyles(chartStyles('light'), {
      prevClose: true, scale: { fontSize: 14, textColor: '#222222' }, cross: { style: 'solid', color: '#abcdef' },
      lastLine: false, lastLabel: false, hiLow: false, gridV: { on: false },
    })
    expect(m.candle.bar.compareRule).toBe('previous_close')
    expect(m.yAxis.tickText).toMatchObject({ size: 14, color: '#222222' })
    expect(m.crosshair.vertical.line).toMatchObject({ style: 'solid', color: '#abcdef' })
    expect(m.candle.priceMark.last).toMatchObject({ line: { show: false }, text: { show: false } })
    expect(m.candle.priceMark.high.show).toBe(false)
    expect(m.grid.vertical.show).toBe(false)
    expect(m.grid.horizontal.show).toBe(true)
  })
  it('tidak mengisi latar kanvas (R2) dan tidak mengubah base', () => {
    const base = chartStyles('dark')
    const copy = JSON.stringify(base)
    const m = mergeStyles(base, { bg: { c1: '#000000' } })
    expect(JSON.stringify(base)).toBe(copy)
    expect('backgroundColor' in m).toBe(false)
  })
})

describe('helper', () => {
  it('extraSettings: bawaan', () => {
    expect(extraSettings({})).toEqual({ pricePrecision: undefined, timezone: '', yPos: 'right', yType: 'normal' })
    expect(extraSettings({ precision: 0, timezone: 'UTC', yPos: 'left', yType: 'logarithm' }))
      .toEqual({ pricePrecision: 0, timezone: 'UTC', yPos: 'left', yType: 'logarithm' })
  })
  it('latar: kosong, solid, gradien', () => {
    expect(backgroundCss({})).toBeUndefined()
    expect(backgroundCss({ bg: { c1: '#111111' } })).toBe('#111111')
    expect(backgroundCss({ bg: { mode: 'gradient', c1: '#111111', c2: '#222222' } })).toBe('linear-gradient(to bottom, #111111, #222222)')
  })
  it('watermark: bawaan nama simbol + TF', () => {
    expect(watermarkText({}, 'XAUUSD, M15')).toBeNull()
    expect(watermarkText({ watermark: { on: true } }, 'XAUUSD, M15')).toBe('XAUUSD, M15')
    expect(watermarkText({ watermark: { on: true, text: 'Emas' } }, 'XAUUSD, M15')).toBe('Emas')
  })
  it('opasitas warna', () => {
    expect(withOpacity('#112233', 1)).toBe('#112233')
    expect(withOpacity('#112233', 0.5)).toBe('#11223380')
    expect(splitColor('#11223380').hex).toBe('#112233')
    expect(splitColor('#11223380').opacity).toBeCloseTo(0.5, 1)
    expect(splitColor('#abc')).toEqual({ hex: '#aabbcc', opacity: 1 })
  })
})
