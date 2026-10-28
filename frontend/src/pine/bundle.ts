// Bundel PineTS (214 KB gzip) dimuat lazy: chunk terpisah, baru diunduh ketika ada instance Pine di chart.
// Jalur relatif ke node_modules: package.json pinets tidak mengekspor bundel UMD ini.
import { PineHost } from './host'

export const loadPineBundle = async (): Promise<string> =>
  (await import('../../node_modules/pinets/dist/pinets.min.browser.js?raw')).default

let shared: PineHost | null = null
export const sharedPineHost = (): PineHost => (shared ??= new PineHost(loadPineBundle))
