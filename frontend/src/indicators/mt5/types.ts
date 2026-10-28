// Skema indikator MT5: input bertipe seperti di MT5, fungsi hitung murni, definisi buffer untuk gambar.
export interface Bar { o: number; h: number; l: number; c: number; v: number; rv?: number }
export type Series = (number | null)[]
export type InputValue = number | string | boolean
export type Inputs = Record<string, InputValue>

export interface EnumOption { value: string; label: string; hidden?: boolean }
export interface InputDef {
  key: string
  label: string
  type: 'int' | 'float' | 'enum' | 'bool' | 'string' | 'color'   // string/color dipakai input Pine (T7C-1)
  /** input yang tidak terbaca pemindai: tampil dengan nilai bawaan, tidak bisa diubah (Pine) */
  disabled?: boolean
  default: InputValue
  min?: number
  max?: number
  options?: EnumOption[]
}

export type BufferStyle = 'line' | 'histogram' | 'dots' | 'arrow' | 'none'
export interface BufferDef {
  key: string
  label: string
  color: string
  width: number
  style: BufferStyle
  /** histogram berwarna: buffer lain (nilai 0/1) memilih salah satu dari `palette` */
  colorFrom?: string
  palette?: string[]
  /** style 'arrow': arah panah (tip ke atas di atas nilai / ke bawah di bawah nilai); kosong = segitiga biasa */
  arrow?: 'up' | 'down'
}

export type Group = 'trend' | 'oscillator' | 'volume' | 'billwilliams'

export interface IndicatorSpec {
  type: string                       // MT5_<NAMA>
  label: string
  group: Group
  pane: 'main' | 'sub'
  inputs: InputDef[]
  buffers: BufferDef[]
  levels?: number[]
  precision?: number                 // desimal tampilan; kosong = digit harga simbol
  yMin?: number                      // batas bawah sumbu Y (mis. 0 untuk Volumes)
  /** panjang keluaran = bars.length + horizon(inputs): nilai yang digeser ke kanan bar terakhir */
  horizon?: (inputs: Inputs) => number
  compute: (bars: Bar[], inputs: Inputs) => Record<string, Series>
}

export interface BufferStyleSetting { color: string; width: number; style: BufferStyle; visible: boolean }
export interface IndicatorInstance {
  id: string
  type: string
  inputs: Inputs
  style: { buffers: Record<string, BufferStyleSetting>; levels?: number[] }
  visible: boolean
}

export const MAX_INSTANCES = 20

export const MA_METHODS: EnumOption[] = [
  { value: 'SMA', label: 'Simple' }, { value: 'EMA', label: 'Exponential' },
  { value: 'SMMA', label: 'Smoothed' }, { value: 'LWMA', label: 'Linear Weighted' },
]
export const APPLIED_PRICES: EnumOption[] = [
  { value: 'CLOSE', label: 'Close' }, { value: 'OPEN', label: 'Open' }, { value: 'HIGH', label: 'High' },
  { value: 'LOW', label: 'Low' }, { value: 'MEDIAN', label: 'Median Price (HL/2)' },
  { value: 'TYPICAL', label: 'Typical Price (HLC/3)' }, { value: 'WEIGHTED', label: 'Weighted Close (HLCC/4)' },
]
/** Real disembunyikan: belum ada `rv` di bar (semua real_volume = 0); dihitung sebagai Tick (keputusan T7B-1). */
export const VOLUME_TYPES: EnumOption[] = [
  { value: 'TICK', label: 'Tick' }, { value: 'REAL', label: 'Real', hidden: true },
]
