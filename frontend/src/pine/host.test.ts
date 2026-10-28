import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSrcdoc, CSP, PineHost, type PineBar } from './host'

const BARS: PineBar[] = [1, 2, 3].map((i) => ({ openTime: i * 1000, open: i, high: i, low: i, close: i, volume: 1 }))
const okResult = { overlay: true, title: 't', plots: [{ key: 'a', title: 'a', kind: 'line', color: '#ff0000', values: [1, 2, 3] }], warnings: [], ignored: [] }

let hosts: PineHost[] = []
const mk = (timeout = 3000) => { const h = new PineHost(async () => '/*lib*/', timeout); hosts.push(h); return h }
const frames = () => [...document.querySelectorAll('iframe')]

/** Tunggu iframe dibuat lalu kirim `ready` dari contentWindow-nya, seperti runner asli. */
async function boot(): Promise<{ frame: HTMLIFrameElement; post: ReturnType<typeof vi.spyOn>; send: (data: unknown, source?: unknown) => void }> {
  await vi.waitFor(() => expect(frames().length).toBeGreaterThan(0))
  const frame = frames().at(-1)!
  const win = frame.contentWindow!
  const post = vi.spyOn(win, 'postMessage')
  const send = (data: unknown, source: unknown = win) => window.dispatchEvent(new MessageEvent('message', { data, source: source as Window }))
  send({ id: 0, ready: true })
  return { frame, post, send }
}

beforeEach(() => { document.body.innerHTML = '' })
afterEach(() => { hosts.forEach((h) => h.dispose()); hosts = []; vi.useRealTimers() })

describe('PineHost: iframe sandbox', () => {
  it('iframe sandbox="allow-scripts" TANPA allow-same-origin, srcdoc memuat CSP dan bundel, tersembunyi', async () => {
    const h = mk()
    void h.run({ src: 's', bars: BARS, inputs: {} }).catch(() => {})
    const { frame } = await boot()
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('sandbox')).not.toContain('same-origin')
    expect(frame.srcdoc).toContain(CSP)
    expect(frame.srcdoc).toContain('/*lib*/')
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(frame.style.visibility).toBe('hidden')
  })
  it('satu iframe dipakai bersama banyak permintaan', async () => {
    const h = mk()
    const p1 = h.run({ src: 's', bars: BARS, inputs: {} })
    const { post, send } = await boot()
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    send({ id: post.mock.calls[0][0].id, ok: true, result: okResult })
    await p1
    const p2 = h.run({ src: 's', bars: BARS, inputs: {} })
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    send({ id: post.mock.calls[1][0].id, ok: true, result: okResult })
    await p2
    expect(frames()).toHaveLength(1)
  })
  it('srcdoc: `</script` di dalam bundel dinetralkan', () => {
    expect(buildSrcdoc('var a="</script><b>";')).not.toMatch(/var a="<\/script>/)
  })
})

describe('PineHost: protokol pesan', () => {
  it('permintaan membawa id, src, bars, inputs; hasil sah diteruskan', async () => {
    const h = mk()
    const p = h.run({ src: 'SRC', bars: BARS, inputs: { len: 5 } })
    const { post, send } = await boot()
    await vi.waitFor(() => expect(post).toHaveBeenCalled())
    const msg = post.mock.calls[0][0]
    expect(msg).toMatchObject({ type: 'run', src: 'SRC', inputs: { len: 5 } })
    expect(msg.bars).toHaveLength(3)
    expect(typeof msg.id).toBe('number')
    send({ id: msg.id, ok: true, ms: 5, result: okResult })
    const r = await p
    expect(r.plots[0].values).toEqual([1, 2, 3])
  })
  it('galat dari runner → penolakan dengan pesan', async () => {
    const h = mk()
    const p = h.run({ src: 'x', bars: BARS, inputs: {} })
    const { post, send } = await boot()
    await vi.waitFor(() => expect(post).toHaveBeenCalled())
    send({ id: post.mock.calls[0][0].id, ok: false, error: 'Syntax error baris 3' })
    await expect(p).rejects.toThrow('Syntax error baris 3')
  })
  it('hasil dengan panjang salah ditolak (bukan dipakai)', async () => {
    const h = mk()
    const p = h.run({ src: 'x', bars: BARS, inputs: {} })
    const { post, send } = await boot()
    await vi.waitFor(() => expect(post).toHaveBeenCalled())
    send({ id: post.mock.calls[0][0].id, ok: true, result: { ...okResult, plots: [{ ...okResult.plots[0], values: [1] }] } })
    await expect(p).rejects.toThrow(/panjang/)
  })
  it('pesan dari sumber asing diabaikan (tidak menyelesaikan permintaan), id palsu ditolak', async () => {
    const h = mk()
    const p = h.run({ src: 'x', bars: BARS, inputs: {} })
    const { post, send } = await boot()
    await vi.waitFor(() => expect(post).toHaveBeenCalled())
    const id = post.mock.calls[0][0].id
    const other = document.createElement('iframe')
    document.body.appendChild(other)
    const before = h.rejected
    send({ id, ok: true, result: okResult }, other.contentWindow)   // sumber bukan iframe Pine
    send({ id, ok: true, result: okResult }, window)                // sumber induk sendiri
    send({ id, ok: true, result: okResult }, null)
    expect(h.rejected).toBe(before + 3)
    let settled = false
    void p.then(() => { settled = true }, () => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    send({ id: 9999, ok: true, result: okResult })                  // sumber benar tetapi id tak dikenal
    expect(h.rejected).toBe(before + 4)
    send({ id, ok: true, result: okResult })                        // yang sah
    await expect(p).resolves.toBeTruthy()
  })
  it('pesan bukan objek / tanpa id ditolak', async () => {
    const h = mk()
    void h.run({ src: 'x', bars: BARS, inputs: {} }).catch(() => {})
    const { send } = await boot()
    const before = h.rejected
    send('string'); send(null); send({ ok: true })
    expect(h.rejected).toBe(before + 3)
  })
})

describe('PineHost: batas waktu', () => {
  it('lewat batas waktu → iframe dibuang, permintaan gagal, iframe baru dibuat untuk permintaan berikutnya', async () => {
    const h = mk(60)
    const p = h.run({ src: 'loop', bars: BARS, inputs: {} })
    const first = await boot()
    await vi.waitFor(() => expect(first.post).toHaveBeenCalled())
    await expect(p).rejects.toThrow(/batas waktu/)
    expect(h.recreated).toBe(1)
    expect(document.body.contains(first.frame)).toBe(false)
    const p2 = h.run({ src: 'ok', bars: BARS, inputs: {} })
    const second = await boot()
    expect(second.frame).not.toBe(first.frame)
    await vi.waitFor(() => expect(second.post).toHaveBeenCalled())
    second.send({ id: second.post.mock.calls[0][0].id, ok: true, result: okResult })
    await expect(p2).resolves.toBeTruthy()
  })
})
