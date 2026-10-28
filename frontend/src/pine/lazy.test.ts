// @vitest-environment node
// Bundel PineTS (214 KB gzip) tidak boleh ikut chunk utama: hanya bundle.ts yang memuatnya, lewat import() dinamis ?raw.
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SRC = resolve(import.meta.dirname, '..')
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
  const p = join(d, n)
  return statSync(p).isDirectory() ? (n === '__golden__' || n === '__fixtures__' ? [] : walk(p)) : /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : []
})

describe('bundel PineTS dimuat lazy', () => {
  const files = walk(SRC)
  it('tidak ada impor statis pinets di kode aplikasi', () => {
    for (const f of files) {
      const t = readFileSync(f, 'utf8')
      expect(/^\s*import[^\n]*['"]pinets[^'"]*['"]/m.test(t), f).toBe(false)
    }
  })
  it('satu-satunya rujukan adalah import() dinamis ?raw di bundle.ts', () => {
    const hits = files.filter((f) => /pinets\.min\.browser/.test(readFileSync(f, 'utf8')))
    expect(hits.map((f) => f.replace(/\\/g, '/').split('/src/')[1])).toEqual(['pine/bundle.ts'])
    expect(readFileSync(join(SRC, 'pine/bundle.ts'), 'utf8')).toMatch(/await import\('[^']*pinets\.min\.browser\.js\?raw'\)/)
  })
  it('pinets dikunci persis 0.13.1 di package.json', () => {
    const pkg = JSON.parse(readFileSync(resolve(SRC, '../package.json'), 'utf8'))
    expect(pkg.devDependencies.pinets).toBe('0.13.1')
  })
})
