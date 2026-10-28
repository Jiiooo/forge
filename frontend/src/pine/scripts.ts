// Daftar skrip Pine tersimpan (server hanya menyimpan). Store modul kecil untuk dialog dan chart (useSyncExternalStore).
import { api, type CustomIndicator } from '../api'

export const PINE_ENGINE = 'pinets'
export const PINE_ENGINE_VERSION = '0.13.1'
export const PINE_PREFIX = 'pine:'
export const scriptIdOf = (type: string): string | null => (type.startsWith(PINE_PREFIX) ? type.slice(PINE_PREFIX.length) : null)

let scripts: CustomIndicator[] = []
let loaded: 'no' | 'loading' | 'yes' = 'no'
let version = 0
const listeners = new Set<() => void>()
const emit = () => { version++; listeners.forEach((l) => l()) }

export const scriptsStore = {
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } },
  getVersion: () => version,
  list: () => scripts,
  get: (id: string) => scripts.find((s) => s.id === id),
  isLoaded: () => loaded === 'yes',
  /** Muat dari server sekali (atau paksa ulang). Galat jaringan tidak menjatuhkan app: daftar tetap seperti sebelumnya. */
  async load(force = false): Promise<void> {
    if (loaded === 'loading' || (loaded === 'yes' && !force)) return
    loaded = 'loading'
    try {
      scripts = (await api.customIndicators()).scripts
      loaded = 'yes'
    } catch {
      loaded = 'no'
    }
    emit()
  },
  async save(id: string, name: string, source: string): Promise<CustomIndicator> {
    const cur = scripts.find((s) => s.id === id)
    const row = await api.putCustomIndicator(id, { name, source, engine: PINE_ENGINE, engine_version: PINE_ENGINE_VERSION }, cur ? cur.version : null)
    scripts = [...scripts.filter((s) => s.id !== id), row].sort((a, b) => a.name.localeCompare(b.name))
    emit()
    return row
  },
  async remove(id: string): Promise<void> {
    await api.deleteCustomIndicator(id)
    scripts = scripts.filter((s) => s.id !== id)
    emit()
  },
  /** hanya untuk tes */
  _reset() { scripts = []; loaded = 'no'; emit() },
}

export const newScriptId = (): string => `scr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
