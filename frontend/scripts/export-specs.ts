// Ekspor skema indikator MT5 (tanpa fungsi) ke shared/mt5_specs.json: satu-satunya sumber skema untuk server Python.
// Jalankan: npm run export-specs (Node 24 membuang tipe sendiri; specs.ts dimuat lewat ssrLoadModule Vite).
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

interface SpecLike {
  type: string; label: string; group: string; pane: string
  inputs: { key: string; type: string; default: unknown }[]
  buffers: { key: string; label: string; style: string }[]
  levels?: number[]
  horizon?: (i: Record<string, unknown>) => number
}

const HERE = dirname(fileURLToPath(import.meta.url))
export const SPECS_JSON = join(HERE, '..', '..', 'shared', 'mt5_specs.json')

/** Sumber horizon: input bernilai sama dengan horizon ("input:<key>"), selain itu "custom" (dihitung di kode Python). */
function horizonKind(s: SpecLike): string | undefined {
  if (!s.horizon) return undefined
  const base = Object.fromEntries(s.inputs.map((d) => [d.key, d.default]))
  for (const d of s.inputs) {
    if (d.type !== 'int') continue
    if (s.horizon({ ...base, [d.key]: 37 }) === 37 && s.inputs.every((o) => o === d || o.type !== 'int' || s.horizon!({ ...base, [o.key]: 37 }) !== 37)) return `input:${d.key}`
  }
  return 'custom'
}

export function buildSpecsJson(specs: SpecLike[]): string {
  const out = specs.map((s) => ({
    type: s.type, label: s.label, group: s.group, pane: s.pane,
    inputs: s.inputs,
    buffers: s.buffers.map((b) => ({ key: b.key, label: b.label, style: b.style })),
    ...(s.levels ? { levels: s.levels } : {}),
    ...(s.horizon ? { horizon_kind: horizonKind(s) } : {}),
  }))
  return JSON.stringify(out, null, 2) + '\n'
}

async function main(): Promise<void> {
  const { createServer } = await import('vite')
  const server = await createServer({ root: join(HERE, '..'), configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
  try {
    const mod = await server.ssrLoadModule('/src/indicators/mt5/specs.ts')
    writeFileSync(SPECS_JSON, buildSpecsJson(mod.SPECS as SpecLike[]))
    console.log(`ditulis ${SPECS_JSON} (${(mod.SPECS as SpecLike[]).length} spec)`)
  } finally {
    await server.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
