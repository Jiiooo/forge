import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { api, type CustomIndicator } from '../api'
import { IndicatorDialog } from './IndicatorDialog'
import { scriptsStore } from '../pine/scripts'
import type { IndicatorInstance } from '../indicators/mt5/types'

const fx = (n: string) => readFileSync(resolve(import.meta.dirname, '../pine/__fixtures__', n + '.pine'), 'utf8')
const S01 = fx('s01_inputs_ma')
const row = (id: string, name: string, source: string, version = 1): CustomIndicator =>
  ({ id, name, source, engine: 'pinets', engine_version: '0.13.1', version, created_at: 1, updated_at: 1 })

let db: CustomIndicator[] = []
let latest: IndicatorInstance[] = []

function Host({ initial = [] }: { initial?: IndicatorInstance[] }) {
  const [v, setV] = useState(initial)
  latest = v
  return <IndicatorDialog value={v} onChange={setV} onClose={() => {}} />
}

beforeEach(() => {
  db = []
  scriptsStore._reset()
  vi.spyOn(api, 'customIndicators').mockImplementation(async () => ({ scripts: [...db] }))
  vi.spyOn(api, 'putCustomIndicator').mockImplementation(async (id, t, version) => {
    const cur = db.find((x) => x.id === id)
    const r = { ...row(id, t.name, t.source, (cur?.version ?? 0) + 1) }
    if (cur && version !== cur.version) throw new Error('Skrip sudah diubah di perangkat lain')
    db = [...db.filter((x) => x.id !== id), r]
    return r
  })
  vi.spyOn(api, 'deleteCustomIndicator').mockImplementation(async (id) => { db = db.filter((x) => x.id !== id); return { deleted: true } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const openPine = () => fireEvent.click(screen.getByRole('tab', { name: 'Pine' }))
async function addScript(name: string, source: string) {
  fireEvent.click(screen.getByText('＋ Skrip baru'))
  fireEvent.change(screen.getByLabelText('Nama skrip'), { target: { value: name } })
  fireEvent.change(screen.getByLabelText('Source Pine'), { target: { value: source } })
}

describe('Dialog Pine', () => {
  it('menampilkan teks lisensi mesin', async () => {
    render(<Host />)
    openPine()
    expect(await screen.findByText(/Mesin Pine: PineTS/)).toBeTruthy()
    expect(screen.getByText(/AGPL-3\.0/)).toBeTruthy()
  })

  it('Periksa menampilkan penolakan per baris dan Simpan tidak mengirim ke server', async () => {
    render(<Host />)
    openPine()
    await addScript('Strategi', '//@version=5\nstrategy("x")\nplot(close)\n')
    fireEvent.click(screen.getByText('Periksa'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Baris 2: strategy\(\) tidak didukung/)
    fireEvent.click(screen.getByText('Simpan'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Baris 2/))
    expect(api.putCustomIndicator).not.toHaveBeenCalled()
  })

  it('skrip sah tersimpan apa adanya dan muncul di daftar', async () => {
    render(<Host />)
    openPine()
    await addScript('MA saya', S01)
    fireEvent.click(screen.getByText('Periksa'))
    expect((await screen.findByRole('status')).textContent).toMatch(/Tidak ada masalah/)
    fireEvent.click(screen.getByText('Simpan'))
    await waitFor(() => expect(screen.getByText('MA saya')).toBeTruthy())
    expect(api.putCustomIndicator).toHaveBeenCalledWith(expect.stringMatching(/^scr-/), { name: 'MA saya', source: S01, engine: 'pinets', engine_version: '0.13.1' }, null)
  })

  it('nama kosong ditolak', async () => {
    render(<Host />)
    openPine()
    await addScript('', S01)
    fireEvent.click(screen.getByText('Simpan'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/nama/i)
    expect(api.putCustomIndicator).not.toHaveBeenCalled()
  })

  it('memasang skrip yang sama dua kali dengan input berbeda', async () => {
    db = [row('scr-aaaaaaaa', 'MA saya', S01)]
    render(<Host />)
    openPine()
    fireEvent.click(await screen.findByRole('button', { name: 'Pasang MA saya' }))
    fireEvent.change(screen.getByLabelText('Length'), { target: { value: '9' } })
    fireEvent.click(screen.getByText('← Kembali'))
    openPine()
    fireEvent.click(await screen.findByRole('button', { name: 'Pasang MA saya' }))
    fireEvent.change(screen.getByLabelText('Length'), { target: { value: '30' } })
    fireEvent.click(screen.getByLabelText('Use EMA'))
    fireEvent.click(screen.getByText('← Kembali'))
    expect(latest.map((i) => i.type)).toEqual(['pine:scr-aaaaaaaa', 'pine:scr-aaaaaaaa'])
    expect(latest.map((i) => [i.inputs.len, i.inputs.useEma])).toEqual([[9, true], [30, false]])
    expect(new Set(latest.map((i) => i.id)).size).toBe(2)
  })

  it('input yang tidak terbaca tampil nonaktif dengan nilai bawaan', async () => {
    db = [row('scr-bbbbbbbb', 'Aneh', '//@version=5\nindicator("a")\nn = input.int(math.max(1, 2), "N")\nplot(close)\n')]
    render(<Host />)
    openPine()
    fireEvent.click(await screen.findByRole('button', { name: 'Pasang Aneh' }))
    expect((screen.getByLabelText('N') as HTMLInputElement).disabled).toBe(true)
  })

  it('hapus skrip yang dipakai: tanya dulu, lalu instance ikut dihapus', async () => {
    db = [row('scr-aaaaaaaa', 'MA saya', S01)]
    const inst = (id: string): IndicatorInstance => ({ id, type: 'pine:scr-aaaaaaaa', inputs: {}, style: { buffers: {} }, visible: true })
    render(<Host initial={[inst('a'), inst('b')]} />)
    openPine()
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus skrip MA saya' }))
    expect(screen.getByText(/Dipakai 2 indikator/)).toBeTruthy()
    expect(api.deleteCustomIndicator).not.toHaveBeenCalled()
    expect(latest).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Ya, hapus MA saya' }))
    await waitFor(() => expect(latest).toHaveLength(0))
    expect(api.deleteCustomIndicator).toHaveBeenCalledWith('scr-aaaaaaaa')
    expect(db).toHaveLength(0)
  })

  it('batal hapus tidak menghapus apa pun', async () => {
    db = [row('scr-aaaaaaaa', 'MA saya', S01)]
    render(<Host />)
    openPine()
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus skrip MA saya' }))
    fireEvent.click(screen.getByRole('button', { name: 'Batal hapus' }))
    expect(api.deleteCustomIndicator).not.toHaveBeenCalled()
    expect(screen.getByText('MA saya')).toBeTruthy()
  })

  it('instance dengan skrip yang tidak ada tetap di prefs dan tampil "skrip tidak ditemukan"', async () => {
    const orphan: IndicatorInstance = { id: 'x', type: 'pine:scr-hilang01', inputs: {}, style: { buffers: {} }, visible: true }
    render(<Host initial={[orphan]} />)
    expect(await screen.findByText('Pine: skrip tidak ditemukan')).toBeTruthy()
    expect(latest).toEqual([orphan])
    expect(screen.queryByRole('button', { name: /^Ubah/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Hapus Pine/ }))
    expect(latest).toHaveLength(0)
  })

  it('konflik versi dari server tampil sebagai pesan, bukan crash', async () => {
    db = [row('scr-aaaaaaaa', 'MA saya', S01, 3)]
    render(<Host />)
    openPine()
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah skrip MA saya' }))
    db = [row('scr-aaaaaaaa', 'MA saya', S01, 4)]   // perangkat lain mengubah
    fireEvent.click(screen.getByText('Simpan'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/diubah di perangkat lain/)
  })
})
