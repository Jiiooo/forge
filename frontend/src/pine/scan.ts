// Pemindai sederhana source Pine untuk UX (validasi + daftar input). Keamanan tetap di sandbox, bukan di sini.
// Pine tidak punya komentar blok; komentar = `//` sampai akhir baris, string = '...' atau "..." satu baris.

/** Salinan source dengan panjang & baris sama: isi komentar dan isi string diganti spasi (tanda kutip dipertahankan). */
export function maskSource(src: string): string {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') { out += src[i] === '\r' ? '\r' : ' '; i++ }
    } else if (c === '"' || c === "'") {
      out += c
      i++
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < n && src[i + 1] !== '\n') { out += '  '; i += 2 } else { out += ' '; i++ }
      }
      if (i < n && src[i] === c) { out += c; i++ }
    } else { out += c; i++ }
  }
  return out
}

/** Indeks tanda kurung penutup yang cocok dengan `(` di `open` (menghormati string), atau -1. Berjalan di source asli. */
export function matchParen(src: string, open: number): number {
  let depth = 0
  let i = open
  while (i < src.length) {
    const c = src[i]
    if (c === '"' || c === "'") {
      i++
      while (i < src.length && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++
      continue
    } else if (c === '(') depth++
    else if (c === ')') { depth--; if (depth === 0) return i }
    i++
  }
  return -1
}

/** Pecah argumen pada koma tingkat teratas (kurung/siku/kurawal dan string dihormati). */
export function splitArgs(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1
      cur += text.slice(i, j + 1)
      i = j
      continue
    }
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') depth--
    if (c === ',' && depth === 0) { out.push(cur); cur = '' } else cur += c
  }
  if (cur.trim() !== '') out.push(cur)
  return out.map((s) => s.trim())
}

export const lineOf = (src: string, index: number): number => {
  let line = 1
  for (let i = 0; i < index && i < src.length; i++) if (src[i] === '\n') line++
  return line
}
