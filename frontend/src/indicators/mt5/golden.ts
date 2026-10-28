// Pemuat CSV emas MT5 (G2), hanya dipakai tes. Baca .csv.gz + manifest.json di __golden__/.
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Bar } from './types'

const DIR = join(__dirname, '__golden__')

export interface GoldenColumn { name: string; indicator: string; buffer: string; params: Record<string, string>; shift: number }
export interface GoldenFile { file: string; symbol: string; timeframe: string; set: string; bars: Bar[]; columns: GoldenColumn[]; values: Record<string, (number | null)[]> }

function parseParams(s: string): Record<string, string> {
  return Object.fromEntries(s.split(';').map((kv) => { const j = kv.indexOf('='); return [kv.slice(0, j), kv.slice(j + 1)] }))
}

type ManifestFile = { file: string; symbol: string; timeframe: string; set?: string; columns: { name: string; indicator: string; buffer: string; params: string; shift: number }[] }

function parseFile(f: ManifestFile): GoldenFile {
  const text = gunzipSync(readFileSync(join(DIR, `${f.file}.gz`))).toString('utf8')
  const lines = text.trim().split(/\r?\n/)
  const head = lines[0].split(',')
  const idx = new Map(head.map((h, i) => [h, i]))
  const bars: Bar[] = []
  const values: Record<string, (number | null)[]> = Object.fromEntries(f.columns.map((c) => [c.name, []]))
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    const g = (n: string) => Number(cells[idx.get(n) as number])
    bars.push({ o: g('open'), h: g('high'), l: g('low'), c: g('close'), v: g('tick_volume'), rv: g('real_volume') })
    for (const c of f.columns) {
      const cell = cells[idx.get(c.name) as number]
      values[c.name].push(cell === '' || cell === undefined ? null : Number(cell))
    }
  }
  return {
    file: f.file, symbol: f.symbol, timeframe: f.timeframe, set: f.set ?? '', bars, values,
    columns: f.columns.map((c) => ({ ...c, params: parseParams(c.params) })),
  }
}

export function loadGolden(): GoldenFile[] {
  const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8')) as { files: ManifestFile[] }
  return manifest.files.map(parseFile)
}

/** T7B-2a: ekspor khusus Gator (7 set parameter + Alligator sama), EURUSD H1. Nama kolom: <set>_<ALLIGATOR|GATOR>_<buffer>. */
export function loadGatorGolden(): GoldenFile {
  return parseFile(JSON.parse(readFileSync(join(DIR, 'gator_manifest.json'), 'utf8')) as ManifestFile)
}
