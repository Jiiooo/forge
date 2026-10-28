// Induk sandbox Pine: satu iframe tersembunyi `sandbox="allow-scripts"` (tanpa allow-same-origin → origin kosong: tanpa
// cookie sesi, tanpa akses /api, tanpa akses ke halaman induk) + CSP `default-src 'none'`. Data bar masuk dan hasil
// keluar hanya lewat postMessage. Induk menerima pesan hanya dari contentWindow iframe itu dan hanya untuk id yang dikenal.
import { EXTRACT_SRC, RUNNER_SRC } from './runner-src'

export const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'"
export const MAX_PLOTS = 64
export const TIMEOUT_MS = 3000

export interface PineBar { openTime: number; open: number; high: number; low: number; close: number; volume: number }
export type PlotKind = 'line' | 'step' | 'circles' | 'histogram' | 'columns' | 'hline' | 'fill' | 'background' | 'shape' | 'char'
export interface PinePlot {
  key: string; title: string; kind: PlotKind
  color: string | null              // warna dasar (hex, boleh beralfa)
  values: (number | null)[] | null  // panjang = jumlah bar; shape/char/background: 1/0/null
  colors?: (string | null)[]        // warna per bar bila berbeda dari `color`
  level?: number | null             // hline
  plot1?: string; plot2?: string    // fill
  shape?: string; location?: string; text?: string; char?: string
}
export interface PineResult { overlay: boolean; title: string; plots: PinePlot[]; warnings: string[]; ignored: string[] }

const KINDS: PlotKind[] = ['line', 'step', 'circles', 'histogram', 'columns', 'hline', 'fill', 'background', 'shape', 'char']
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/
const color = (v: unknown): string | null => (typeof v === 'string' && COLOR_RE.test(v) ? v : null)
const short = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '')

/** Hasil dari iframe tidak dipercaya: periksa bentuk, batasi jumlah/panjang, buang yang janggal. */
export function sanitizeResult(raw: unknown, nBars: number): PineResult {
  if (!raw || typeof raw !== 'object') throw new Error('Hasil Pine tidak valid')
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.plots)) throw new Error('Hasil Pine tidak valid')
  if (r.plots.length > MAX_PLOTS) throw new Error(`Hasil Pine melebihi ${MAX_PLOTS} plot`)
  const plots: PinePlot[] = []
  for (const x of r.plots as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || !KINDS.includes(x.kind as PlotKind)) continue
    const kind = x.kind as PlotKind
    const p: PinePlot = { key: short(x.key, 80), title: short(x.title, 80) || short(x.key, 80), kind, color: color(x.color), values: null }
    if (kind === 'hline') p.level = typeof x.level === 'number' && Number.isFinite(x.level) ? x.level : null
    else if (kind === 'fill') { p.plot1 = short(x.plot1, 80); p.plot2 = short(x.plot2, 80) }
    else {
      if (!Array.isArray(x.values) || x.values.length !== nBars) throw new Error(`Plot "${p.title}": panjang data tidak sama dengan jumlah bar`)
      p.values = (x.values as unknown[]).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null))
    }
    if (kind === 'fill' || kind === 'background' || kind === 'line' || kind === 'step' || kind === 'circles' || kind === 'histogram' || kind === 'columns' || kind === 'shape' || kind === 'char') {
      if (Array.isArray(x.colors)) {
        if (x.colors.length !== nBars) throw new Error(`Plot "${p.title}": panjang warna tidak sama dengan jumlah bar`)
        p.colors = (x.colors as unknown[]).map(color)
      }
    }
    if (kind === 'shape') { p.shape = short(x.shape, 40); p.location = short(x.location, 20); p.text = short(x.text, 8) }
    if (kind === 'char') { p.char = short(x.char, 2); p.location = short(x.location, 20) }
    plots.push(p)
  }
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.slice(0, 20).map((s) => short(s, 200)) : [])
  return { overlay: r.overlay === true, title: short(r.title, 80), plots, warnings: strs(r.warnings), ignored: strs(r.ignored) }
}

export function buildSrcdoc(bundle: string): string {
  // `</script` di dalam bundel akan menutup tag lebih awal; di dalam string/regex JS `<\/script` bermakna sama
  const lib = bundle.replace(/<\/script/gi, '<\\/script')
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"></head><body>` +
    `<script>${lib}</script><script>${EXTRACT_SRC}${RUNNER_SRC}</script></body></html>`
}

interface Pending { resolve: (r: PineResult) => void; reject: (e: Error) => void; nBars: number; timer: ReturnType<typeof setTimeout> }
export interface RunRequest { src: string; bars: PineBar[]; inputs: Record<string, number | string | boolean> }

export class PineHost {
  private frame: HTMLIFrameElement | null = null
  private framePromise: Promise<HTMLIFrameElement> | null = null
  private pending = new Map<number, Pending>()
  private seq = 0
  private chain: Promise<unknown> = Promise.resolve()
  private onReady: (() => void) | null = null
  rejected = 0       // pesan dari sumber asing / id tak dikenal (dipakai tes)
  recreated = 0      // berapa kali iframe dibuang karena batas waktu

  private loadBundle: () => Promise<string>
  private timeoutMs: number
  private doc: Document

  constructor(loadBundle: () => Promise<string>, timeoutMs = TIMEOUT_MS, doc: Document = document) {
    this.loadBundle = loadBundle
    this.timeoutMs = timeoutMs
    this.doc = doc
    window.addEventListener('message', this.onMessage)
  }

  dispose(): void {
    window.removeEventListener('message', this.onMessage)
    this.dropFrame(new Error('Pine dihentikan'))
  }

  private onMessage = (ev: MessageEvent): void => {
    const win = this.frame?.contentWindow
    if (!win || ev.source !== win) { this.rejected++; return }
    const m = ev.data as { id?: unknown; ready?: unknown; ok?: unknown; result?: unknown; error?: unknown } | null
    if (!m || typeof m !== 'object' || typeof m.id !== 'number') { this.rejected++; return }
    if (m.id === 0 && m.ready === true) { this.onReady?.(); return }
    const p = this.pending.get(m.id)
    if (!p) { this.rejected++; return }
    clearTimeout(p.timer)
    this.pending.delete(m.id)
    if (m.ok === true) {
      try { p.resolve(sanitizeResult(m.result, p.nBars)) } catch (e) { p.reject(e as Error) }
    } else p.reject(new Error(typeof m.error === 'string' ? m.error.slice(0, 300) : 'Skrip Pine gagal'))
  }

  private dropFrame(err: Error): void {
    this.frame?.remove()
    this.frame = null
    this.framePromise = null
    this.onReady = null
    for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(err); this.pending.delete(id) }
  }

  private ensureFrame(): Promise<HTMLIFrameElement> {
    if (this.frame && this.framePromise) return this.framePromise
    this.framePromise = (async () => {
      const bundle = await this.loadBundle()
      const f = this.doc.createElement('iframe')
      f.setAttribute('sandbox', 'allow-scripts')   // sengaja tanpa allow-same-origin
      f.setAttribute('aria-hidden', 'true')
      f.tabIndex = -1
      f.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden'
      f.srcdoc = buildSrcdoc(bundle)
      this.frame = f
      const ready = new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Mesin Pine tidak siap')), 10000)
        this.onReady = () => { clearTimeout(t); resolve() }
      })
      this.doc.body.appendChild(f)
      await ready
      return f
    })()
    this.framePromise.catch(() => { this.framePromise = null; if (this.frame) this.dropFrame(new Error('Mesin Pine tidak siap')) })
    return this.framePromise
  }

  /** Hitung satu skrip; permintaan diproses berurutan. Menolak dengan Error bila gagal / lewat batas waktu. */
  run(req: RunRequest): Promise<PineResult> {
    const job = this.chain.then(() => this.runOne(req), () => this.runOne(req))
    this.chain = job.catch(() => undefined)
    return job
  }

  private async runOne(req: RunRequest): Promise<PineResult> {
    const f = await this.ensureFrame()
    const win = f.contentWindow
    if (!win) throw new Error('Mesin Pine tidak tersedia')
    const id = ++this.seq
    return new Promise<PineResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return
        this.recreated++
        this.dropFrame(new Error('Skrip Pine melewati batas waktu 3 detik'))
      }, this.timeoutMs)
      this.pending.set(id, { resolve, reject, nBars: req.bars.length, timer })
      win.postMessage({ type: 'run', id, src: req.src, bars: req.bars, inputs: req.inputs }, '*')
    })
  }
}
