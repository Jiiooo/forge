import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validatePine, scanOverlay } from './validate'
import { maskSource } from './scan'

const V5 = '//@version=5\nindicator("t")\nplot(close)\n'
const body = (extra: string, head = '//@version=5\nindicator("t")\n') => `${head}${extra}\n`
const fx = (n: string) => readFileSync(resolve(import.meta.dirname, '__fixtures__', n + '.pine'), 'utf8')
const lines = (src: string) => validatePine(src).map((i) => i.line)

describe('validatePine: sumber yang diterima', () => {
  it('skrip sah tanpa masalah', () => expect(validatePine(V5)).toEqual([]))
  it('v6 diterima', () => expect(validatePine(V5.replace('5', '6'))).toEqual([]))
  it('komentar lisensi sebelum versi dilewati', () => expect(validatePine('// lisensi\n\n// deskripsi\n' + V5)).toEqual([]))
  it('semua skrip spike yang benar lulus', () => {
    for (const n of ['s01_inputs_ma', 's03_rsi_stoch', 's05_lang', 's06_pivots', 's10_visual']) expect(validatePine(fx(n)), n).toEqual([])
  })
  it('CRLF diterima', () => expect(validatePine(V5.replace(/\n/g, '\r\n'))).toEqual([]))
})

describe('validatePine: penolakan dengan nomor baris', () => {
  it('tanpa //@version', () => expect(validatePine('indicator("t")\nplot(close)')[0]).toMatchObject({ line: 1, message: expect.stringContaining('//@version') }))
  it('versi 4 ditolak di barisnya', () => expect(validatePine('\n//@version=4\nindicator("t")\n')[0]).toMatchObject({ line: 2, message: expect.stringContaining('versi 4') }))
  it('awalan //@PineTS ditolak (JavaScript bebas)', () => {
    const r = validatePine('//@PineTS\nindicator("t")\nplot(close)')
    expect(r[0].line).toBe(1)
    expect(r[0].message).toMatch(/PineTS/)
  })
  it('//@pinets ditolak walau didahului versi', () => expect(lines('//@version=5\n//@pinets\nindicator("t")\n')).toContain(2))
  it('tanpa indicator(', () => expect(validatePine('//@version=5\nplot(close)')[0].message).toMatch(/indicator/))
  it('strategy() ditolak', () => {
    const r = validatePine('//@version=5\nstrategy("s")\nstrategy.entry("l", strategy.long)\n')
    expect(r.map((x) => x.line)).toEqual([2, 3])
  })
  it('library() ditolak', () => expect(validatePine('//@version=5\nlibrary("x")\n').some((x) => x.line === 2)).toBe(true))
  it('request.security ditolak', () => expect(lines(body('x = request.security(syminfo.tickerid, "D", close)'))).toEqual([3]))
  it('request.* lain ditolak', () => expect(lines(body('x = request.economic("US","GDP")'))).toEqual([3]))
  it('line.new', () => expect(lines(body('line.new(1, 2, 3, 4)'))).toEqual([3]))
  it('label.new', () => expect(lines(body('label.new(bar_index, high)'))).toEqual([3]))
  it('box.new', () => expect(lines(body('box.new(1, 2, 3, 4)'))).toEqual([3]))
  it('table.new / table.cell', () => expect(lines(body('t = table.new(position.top_right, 1, 1)\ntable.cell(t, 0, 0, "x")'))).toEqual([3, 4]))
  it('polyline.new', () => expect(lines(body('polyline.new(pts)'))).toEqual([3]))
  it('varip', () => expect(lines(body('varip int n = 0'))).toEqual([3]))
  it('import', () => expect(lines('//@version=5\nimport user/lib/1 as l\nindicator("t")\n')).toEqual([2]))
  it('type buatan', () => expect(lines(body('type Pt\n    float x'))).toEqual([3]))
  it('export type / method', () => expect(lines(body('method foo(float x) => x\nexport type A\n    int y'))).toEqual([3, 4]))
  it('r1/r2/r3 dari spike ditolak', () => {
    expect(validatePine(fx('r1_strategy')).length).toBeGreaterThan(0)
    expect(validatePine(fx('r2_security')).length).toBeGreaterThan(0)
    expect(validatePine(fx('r3_line')).length).toBeGreaterThan(0)
  })
  it('hasil terurut menurut baris', () => {
    const r = validatePine('//@version=5\nindicator("t")\nbox.new(1,2,3,4)\nline.new(1,2,3,4)\n')
    expect(r.map((x) => x.line)).toEqual([3, 4])
  })
})

describe('validatePine: jebakan string dan komentar tidak boleh ditolak', () => {
  it.each([
    ['kata terlarang di string', 'x = "strategy( request.security line.new varip"'],
    ['kata terlarang di string kutip tunggal', "x = 'label.new box.new table.cell'"],
    ['kata terlarang di komentar', 'plot(close) // line.new(1,2) dan request.security'],
    ['komentar satu baris penuh', '// import foo\n// type Bar'],
    ['judul plot memuat label.new', 'plot(close, title="label.new")'],
    ['tanda kutip lolos di dalam string', 'x = "a\\"line.new(\\" b"'],
    ['identifier mirip: myline.new bukan line.new', 'myline = 1\nx = myline'],
    ['plot.style_line bukan line.new', 'plot(close, style=plot.style_line)'],
    ['variabel bernama type', 'type = input.string("a", "T")\nplot(close)'],
    ['strategy hanya di string', 'alert("strategy.entry")'],
  ])('%s', (_n, extra) => expect(validatePine(body(extra))).toEqual([]))

  it('string tidak bisa menyelundupkan penolakan: kode setelah string tetap dipindai', () => {
    expect(lines(body('x = "a"\nline.new(1,2,3,4)'))).toEqual([4])
  })
})

describe('maskSource / scanOverlay', () => {
  it('mengosongkan komentar dan isi string, panjang dan baris tetap', () => {
    const src = 'a = "xyz" // kom\nb = 1\n'
    const m = maskSource(src)
    expect(m.length).toBe(src.length)
    expect(m.split('\n').length).toBe(src.split('\n').length)
    expect(m).not.toMatch(/xyz|kom/)
    expect(m).toContain('b = 1')
  })
  it('overlay=true → pane utama', () => expect(scanOverlay('//@version=5\nindicator("a", overlay=true)')).toBe(true))
  it('tanpa overlay → panel bawah', () => expect(scanOverlay('//@version=5\nindicator("a")')).toBe(false))
  it('overlay di dalam judul tidak dihitung', () => expect(scanOverlay('indicator("overlay=true")')).toBe(false))
})
