// Snapshot chart (T12a): gambar kanvas KLineChart (candle, indikator, gambar) + pita watermark di bawah.
import type { Chart } from 'klinecharts'

export interface SnapshotInfo {
  chart: Chart
  symbol: string
  tf: string
  account: string
  timezone: string          // IANA; kosong = jam PC
  bg: string                // warna latar kanvas (tema)
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Bagian tanggal/jam di zona waktu pengaturan (kosong = zona PC). */
export function stampParts(d: Date, timezone: string): { y: string; mo: string; d: string; h: string; mi: string } {
  let tz: string | undefined = timezone || undefined
  try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }) } catch { tz = undefined }
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const o: Record<string, string> = {}
  for (const p of f.formatToParts(d)) o[p.type] = p.value
  return { y: o.year, mo: o.month, d: o.day, h: pad(Number(o.hour)), mi: o.minute }
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_')

/** TradeDesk_XAUUSD_M5_2026-11-12_0751.png */
export function snapshotFileName(symbol: string, tf: string, d: Date, timezone: string): string {
  const t = stampParts(d, timezone)
  return `TradeDesk_${safe(symbol)}_${tf}_${t.y}-${t.mo}-${t.d}_${t.h}${t.mi}.png`
}

/** SIMBOL · TF · akun · waktu · TradeDesk */
export function watermarkLine(i: Pick<SnapshotInfo, 'symbol' | 'tf' | 'account' | 'timezone'>, d: Date): string {
  const t = stampParts(d, i.timezone)
  return `${i.symbol} · ${i.tf} · ${i.account} · ${t.y}-${t.mo}-${t.d} ${t.h}:${t.mi} · TradeDesk`
}

/** Tinggi pita proporsional terhadap gambar (gambar sudah dalam piksel perangkat). */
export const bandHeight = (imgH: number) => Math.max(24, Math.round(imgH * 0.05))

/** Gambar pita watermark di bawah gambar chart. `ctx` boleh tiruan (tes). */
export function paintBand(ctx: CanvasRenderingContext2D, w: number, imgH: number, band: number, text: string, bg: string): void {
  ctx.fillStyle = bg
  ctx.fillRect(0, imgH, w, band)
  ctx.fillStyle = 'rgba(150,150,150,0.5)'
  ctx.fillRect(0, imgH, w, 1)
  ctx.fillStyle = '#8f93a0'
  const size = Math.round(band * 0.45)
  ctx.font = `${size}px 'IBM Plex Sans', sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText(text, Math.round(band * 0.4), imgH + band / 2)
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => res(img)
    img.onerror = () => rej(new Error('Gambar chart gagal dimuat'))
    img.src = url
  })
}

/** Buat Blob PNG: chart (termasuk overlay/gambar) + pita watermark. */
export async function renderSnapshot(i: SnapshotInfo, now = new Date()): Promise<Blob> {
  const url = i.chart.getConvertPictureUrl(true, 'png', i.bg)
  if (!url || url.length < 100) throw new Error('Chart belum siap untuk snapshot')
  const img = await loadImage(url)
  const band = bandHeight(img.height)
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height + band
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('Kanvas tidak tersedia')
  ctx.drawImage(img, 0, 0)
  paintBand(ctx, img.width, img.height, band, watermarkLine(i, now), i.bg)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat PNG'))), 'image/png'))
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Salin: Promise diteruskan langsung ke ClipboardItem agar Safari iOS menerimanya. */
export async function copyBlob(blobPromise: Promise<Blob>): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('Browser tidak mendukung salin gambar')
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })])
}

/** Tab baru: window dibuka sinkron saat klik (anti popup blocker), lalu diarahkan ke blob. */
export function openBlobTab(win: Window | null, blob: Blob): boolean {
  if (!win) return false
  const url = URL.createObjectURL(blob)
  win.location.href = url
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}

export async function shareBlob(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], name, { type: 'image/png' })
  if (!navigator.canShare?.({ files: [file] })) return false
  await navigator.share({ files: [file], title: name })
  return true
}
