// Validasi source Pine di frontend (UX): tolak fitur yang tidak didukung dengan pesan + nomor baris.
// Pindai dilakukan pada salinan yang komentar dan isi stringnya sudah dikosongkan (scan.ts), bukan teks mentah.
import { maskSource } from './scan'

export interface PineIssue { line: number; message: string }

const FORBIDDEN: { re: RegExp; message: string }[] = [
  { re: /(?<![\w.])strategy\s*[(.]/, message: 'strategy() tidak didukung: hanya indicator()' },
  { re: /(?<![\w.])library\s*\(/, message: 'library() tidak didukung: hanya indicator()' },
  { re: /(?<![\w.])request\s*\./, message: 'request.* (data simbol/timeframe lain) tidak didukung' },
  { re: /(?<![\w.])line\s*\.\s*new\b/, message: 'line.new (objek gambar) tidak didukung' },
  { re: /(?<![\w.])label\s*\.\s*new\b/, message: 'label.new (objek gambar) tidak didukung' },
  { re: /(?<![\w.])box\s*\.\s*new\b/, message: 'box.new (objek gambar) tidak didukung' },
  { re: /(?<![\w.])table\s*\./, message: 'table.* tidak didukung' },
  { re: /(?<![\w.])polyline\s*\./, message: 'polyline.* tidak didukung' },
  { re: /(?<![\w.])varip\b/, message: 'varip tidak didukung' },
  { re: /^\s*import\s/, message: 'import (pustaka lain) tidak didukung' },
  { re: /^\s*(?:export\s+)?type\s+[A-Za-z_]/, message: 'type (tipe buatan) tidak didukung' },
  { re: /^\s*(?:export\s+)?method\s+[A-Za-z_]/, message: 'method (metode buatan) tidak didukung' },
]

const VERSION_RE = /^\/\/\s*@version\s*=\s*(\d+)\s*$/

export function validatePine(src: string): PineIssue[] {
  const issues: PineIssue[] = []
  const raw = src.split('\n')
  const masked = maskSource(src).split('\n')

  // awalan //@PineTS membuat mesin menjalankan JavaScript bebas: tolak di baris mana pun
  raw.forEach((l, i) => { if (/^\s*\/\/\s*@pinets/i.test(l)) issues.push({ line: i + 1, message: 'Awalan //@PineTS (mode JavaScript) ditolak: pakai //@version=5 atau 6' }) })

  // baris bermakna pertama: lewati kosong dan komentar biasa (lisensi, deskripsi)
  let versionOk = false
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i].trim()
    if (t === '' || (t.startsWith('//') && !/^\/\/\s*@/.test(t))) continue
    if (/^\/\/\s*@pinets/i.test(t)) { versionOk = true; break }   // sudah dilaporkan di atas
    const m = VERSION_RE.exec(t)
    if (m && (m[1] === '5' || m[1] === '6')) { versionOk = true; break }
    if (m) { issues.push({ line: i + 1, message: `Pine versi ${m[1]} tidak didukung: pakai //@version=5 atau 6` }); versionOk = true; break }
    if (t.startsWith('//')) continue   // anotasi lain (//@description, dll.) sebelum versi
    issues.push({ line: i + 1, message: 'Baris pertama yang bermakna harus //@version=5 atau //@version=6' })
    versionOk = true
    break
  }
  if (!versionOk && !issues.length) issues.push({ line: 1, message: 'Source kosong: tulis //@version=5 atau 6 lalu indicator(...)' })

  let hasIndicator = false
  masked.forEach((l, i) => {
    if (/(?<![\w.])indicator\s*\(/.test(l)) hasIndicator = true
    for (const f of FORBIDDEN) if (f.re.test(l)) issues.push({ line: i + 1, message: f.message })
  })
  if (!hasIndicator && !issues.some((x) => /strategy|library/.test(x.message))) {
    issues.push({ line: 1, message: 'Wajib ada indicator(...)' })
  }
  return issues.sort((a, b) => a.line - b.line)
}

/** Pane utama bila indicator(..., overlay=true); selain itu panel bawah (bawaan Pine). */
export function scanOverlay(src: string): boolean {
  const m = /(?<![\w.])indicator\s*\(([^)]*)\)/.exec(maskSource(src).replace(/\n/g, ' '))
  return !!m && /\boverlay\s*=\s*true\b/.test(m[1])
}
