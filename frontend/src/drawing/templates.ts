// Template gaya alat gambar (T5-4): bernama per alat, global, satu bawaan per alat.
// Hanya kunci gaya yang dikenal yang dipakai; teks/titik gambar tidak pernah ditimpa template.
import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Drawing } from './store'

export interface DrawingTemplate {
  id: string
  tool: string
  name: string
  style: Record<string, unknown>
  is_default: boolean
  version: number
}

/** Kunci gaya yang dibawa template. `text` sengaja tidak ada: isi teks milik gambarnya. */
export const STYLE_KEYS = ['color', 'width', 'dashed', 'levels'] as const

const pick = (style: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(STYLE_KEYS.filter((k) => k in style).map((k) => [k, style[k]]))

/** Gaya yang disimpan dari sebuah gambar. */
export const fromDrawing = (d: Pick<Drawing, 'style'>): Record<string, unknown> => pick(d.style as unknown as Record<string, unknown>)

/** Gabungkan gaya template ke gaya gambar; kunci asing di template diabaikan. */
export function applyTemplate<S extends object>(style: S, tpl: Pick<DrawingTemplate, 'style'> | undefined): S {
  return tpl ? { ...style, ...pick(tpl.style) } : style
}

export const forTool = (list: DrawingTemplate[], tool: string) => list.filter((t) => t.tool === tool)
export const defaultFor = (list: DrawingTemplate[], tool: string) => list.find((t) => t.tool === tool && t.is_default)

// ---------- cache bersama (dibaca sinkron saat membuat gambar baru) ----------
let current: DrawingTemplate[] = []
const listeners = new Set<() => void>()
const set = (l: DrawingTemplate[]) => { current = l; listeners.forEach((f) => f()) }

export const templateList = () => current
/** Gaya awal gambar baru alat ini: gaya bawaan pengguna + template bawaan alat (bila ada). */
export const styleForNew = <S extends object>(base: S, tool: string, list: DrawingTemplate[] = current): S =>
  applyTemplate(base, defaultFor(list, tool))

export async function refreshTemplates(): Promise<DrawingTemplate[]> {
  const r = await api.drawingTemplates()
  set(r.templates)
  return r.templates
}

export async function saveTemplate(t: { id?: string; tool: string; name: string; style: Record<string, unknown>; is_default: boolean; version?: number | null }) {
  await api.putDrawingTemplate(t.id ?? crypto.randomUUID(), { tool: t.tool, name: t.name, style: t.style, is_default: t.is_default }, t.version ?? null)
  await refreshTemplates()
}

export async function removeTemplate(id: string) {
  await api.deleteDrawingTemplate(id)
  await refreshTemplates()
}

/** Daftar template; dimuat saat dipasang dan tiap jendela mendapat fokus. */
export function useTemplates(): DrawingTemplate[] {
  const [, bump] = useState(0)
  useEffect(() => {
    const l = () => bump((n) => n + 1)
    listeners.add(l)
    const load = () => { refreshTemplates().catch(() => undefined) }
    load()
    window.addEventListener('focus', load)
    return () => { listeners.delete(l); window.removeEventListener('focus', load) }
  }, [])
  return current
}

/** Hanya untuk tes. */
export const _setTemplates = set
