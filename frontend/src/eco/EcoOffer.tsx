// Tawaran sekali: laptop dengan RAM kecil diberi pilihan menyalakan Mode hemat (T16-2).
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'

export function EcoOffer({ ramGb, onYes, onLater }: { ramGb: number | null; onYes: () => void; onLater: () => void }) {
  return (
    <Modal title="Mode hemat" onClose={onLater}
           footer={<><Button variant="ghost" onClick={onLater}>Nanti saja</Button><Button variant="primary" onClick={onYes}>Nyalakan Mode hemat</Button></>}>
      <p>Komputer ini punya RAM {ramGb ? `${ramGb} GB` : 'yang kecil'}. Mode hemat membuat Forge lebih ringan dan tidak berat: gerakan layar dimatikan, maksimal 2 chart, dan harga diperbarui sedikit lebih jarang.</p>
      <p className="muted">Bisa diubah kapan saja di menu Pengaturan (ikon roda gigi).</p>
    </Modal>
  )
}
