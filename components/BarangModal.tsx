'use client';

import { useState } from 'react';
import { getSatuanList, validateSatuanList, type SatuanItem } from '@/lib/satuan';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BarangInput {
  kode: string;
  barcode: string;
  nama: string;
  kategori: string;
  subKategori: string;
  hasExpired: boolean;
  expired: string;
  satuanBeli: string;
  satuanJual: string;
  isi: number;
  /** Satuan bertingkat; baris pertama = satuan terkecil (isi 1). */
  satuanList: SatuanItem[];
  hargaBeli: number;
  hargaJualToko: number;
  hargaJualPartai: number;
  hargaJualCabang: number;
  stok: number;
  stokMinimum: number;
  stokMaksimum: number;
  lokasi: string;
  diskon: number;
  pointMember: number;
  pointKaryawan: number;
  tglBeli: string;
  supplier: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

export const KATEGORI_LIST = [
  'MAKANAN', 'MINUMAN', 'SEMBAKO', 'SNACK', 'HERBAL',
  'ROKOK', 'KEBERSIHAN', 'KESEHATAN', 'KOSMETIK', 'ALAT TULIS', 'LAINNYA',
];

export const SATUAN_LIST = [
  'PCS', 'BTL', 'POUCH', 'BJ', 'DOS', 'CRTN',
  'KG', 'GR', 'LITER', 'ML', 'BOX', 'PCK', 'LUSIN', 'SLOP', 'PAK', 'SACHET',
];

export const EMPTY_FORM: BarangInput = {
  kode: '', barcode: '', nama: '', kategori: '', subKategori: '',
  hasExpired: false, expired: '', satuanBeli: 'PCS', satuanJual: 'PCS',
  isi: 1, satuanList: [{ satuan: 'PCS', isi: 1 }], hargaBeli: 0, hargaJualToko: 0, hargaJualPartai: 0, hargaJualCabang: 0, stok: 0,
  stokMinimum: 0, stokMaksimum: 0, lokasi: '', diskon: 0,
  pointMember: 0, pointKaryawan: 0, tglBeli: '', supplier: '',
};

// ─── Konversi dokumen barang → isi form (mode edit) ────────────────────────────

/** Bentuk dokumen barang dari API (`/api/barang`, `/api/barang/:id`). */
export interface BarangDoc {
  kode: string;
  barcode: string;
  nama: string;
  kategori: string;
  subKategori: string;
  hasExpired: boolean;
  expired?: string;
  satuanBeli: string;
  satuanJual: string;
  isi: number;
  satuanList?: SatuanItem[];
  hargaBeli: number;
  hargaJual?: number;
  hargaJualToko: number;
  hargaJualPartai: number;
  hargaJualCabang: number;
  stok: number;
  stokMinimum: number;
  stokMaksimum: number;
  lokasi: string;
  diskon: number;
  pointMember: number;
  pointKaryawan: number;
  tglBeli?: string;
  supplier: string;
}

function toDateInput(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
}

export function barangToForm(b: BarangDoc): BarangInput {
  return {
    kode: b.kode, barcode: b.barcode, nama: b.nama,
    kategori: b.kategori, subKategori: b.subKategori,
    hasExpired: b.hasExpired, expired: toDateInput(b.expired),
    satuanBeli: b.satuanBeli, satuanJual: b.satuanJual, isi: b.isi,
    satuanList: getSatuanList(b),
    hargaBeli: b.hargaBeli ?? 0,
    hargaJualToko: b.hargaJualToko ?? b.hargaJual ?? 0, hargaJualPartai: b.hargaJualPartai ?? 0, hargaJualCabang: b.hargaJualCabang ?? 0,
    stok: b.stok ?? 0,
    stokMinimum: b.stokMinimum, stokMaksimum: b.stokMaksimum,
    lokasi: b.lokasi, diskon: b.diskon, pointMember: b.pointMember,
    pointKaryawan: b.pointKaryawan, tglBeli: toDateInput(b.tglBeli),
    supplier: b.supplier,
  };
}

// ─── Modal ────────────────────────────────────────────────────────────────────

interface ModalProps {
  initialData: BarangInput;
  onClose: () => void;
  onSave: (data: BarangInput) => Promise<void>;
  saving: boolean;
}

export default function BarangModal({ initialData, onClose, onSave, saving }: ModalProps) {
  const [form, setForm] = useState<BarangInput>(initialData);
  const [satuanError, setSatuanError] = useState('');

  function set<K extends keyof BarangInput>(field: K, value: BarangInput[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  const inp = 'border border-gray-300 rounded px-2 py-1 text-xs w-full focus:outline-none focus:ring-1 focus:ring-blue-400 bg-white';
  const lbl = 'block text-xs text-gray-600 mb-0.5';

  const isEdit = initialData.kode !== '';

  const title = isEdit
    ? `Edit Barang  Kode : ${initialData.kode}, Nama : ${initialData.nama}`
    : 'Tambah Barang Baru';

  // ── Satuan bertingkat ─────────────────────────────────────────────────────
  // Baris pertama selalu satuan terkecil dengan isi terkunci 1. Isi baris lain
  // dihitung dalam satuan terkecil (mis. DOS isi 40 = 40 PCS).
  function setSatuanRow(idx: number, patch: Partial<SatuanItem>) {
    setSatuanError('');
    setForm((prev) => ({
      ...prev,
      satuanList: prev.satuanList.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  }

  function addSatuanRow() {
    setSatuanError('');
    setForm((prev) => {
      const used = new Set(prev.satuanList.map((s) => s.satuan));
      const next = SATUAN_LIST.find((s) => !used.has(s)) ?? '';
      const maxIsi = Math.max(...prev.satuanList.map((s) => s.isi));
      return { ...prev, satuanList: [...prev.satuanList, { satuan: next, isi: Math.max(2, maxIsi * 2) }] };
    });
  }

  function removeSatuanRow(idx: number) {
    if (idx === 0) return;
    setSatuanError('');
    setForm((prev) => ({ ...prev, satuanList: prev.satuanList.filter((_, i) => i !== idx) }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const list = form.satuanList.map((s, i) => ({
      satuan: s.satuan.trim().toUpperCase(),
      isi: i === 0 ? 1 : Number(s.isi),
      hargaJualToko: Number(s.hargaJualToko) || 0,
      hargaJualCabang: Number(s.hargaJualCabang) || 0,
    }));
    const err = validateSatuanList(list);
    if (err) { setSatuanError(err); return; }
    // Field lama ikut dikirim konsisten; server juga menyinkronkannya.
    const sorted = [...list].sort((a, z) => a.isi - z.isi);
    const besar = sorted[sorted.length - 1];
    await onSave({
      ...form,
      satuanList: sorted,
      satuanJual: sorted[0].satuan,
      satuanBeli: besar.satuan,
      isi: besar.isi,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-white rounded shadow-2xl w-165 max-h-[92vh] flex flex-col border border-gray-300">
        {/* Title */}
        <div className="bg-blue-100 border-b border-blue-300 px-4 py-2 rounded-t">
          <span className="font-semibold text-sm text-gray-700">{title}</span>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
          <div className="p-4 space-y-3">
            {/* Identitas Barang */}
            <fieldset className="border border-gray-300 rounded px-3 pb-3 pt-1">
              <legend className="text-xs font-semibold text-gray-600 px-1">-Identitas Barang-</legend>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                <div>
                  <label className={lbl}>Kode Barang</label>
                  <input className={inp} value={form.kode} onChange={(e) => set('kode', e.target.value)} required />
                </div>
                <div>
                  <label className={lbl}>Barcode</label>
                  <input className={inp} value={form.barcode} onChange={(e) => set('barcode', e.target.value)} />
                </div>
                <div className="col-span-2">
                  <label className={lbl}>Nama Barang</label>
                  <input className={inp} value={form.nama} onChange={(e) => set('nama', e.target.value)} required />
                </div>
                <div>
                  <label className={lbl}>Kategori</label>
                  <select className={inp} value={form.kategori} onChange={(e) => set('kategori', e.target.value)}>
                    <option value="">-- Pilih --</option>
                    {KATEGORI_LIST.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
                <div>
                  <label className={lbl}>Sub Kategori</label>
                  <input className={inp} value={form.subKategori} onChange={(e) => set('subKategori', e.target.value)} />
                </div>
                <div className="col-span-2 flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.hasExpired}
                      onChange={(e) => set('hasExpired', e.target.checked)}
                      className="w-3.5 h-3.5"
                    />
                    Expired
                  </label>
                  {form.hasExpired && (
                    <input
                      type="date"
                      className={`${inp} w-40`}
                      value={form.expired}
                      onChange={(e) => set('expired', e.target.value)}
                    />
                  )}
                </div>
              </div>
            </fieldset>

            {/* Satuan & Harga */}
            <div className="space-y-3">
              <fieldset className="border border-gray-300 rounded px-3 pb-3 pt-1">
                <legend className="text-xs font-semibold text-gray-600 px-1">-Satuan dan Isi-</legend>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-gray-600">
                      <th className="text-left font-normal pb-0.5">Satuan</th>
                      <th className="text-left font-normal pb-0.5 w-20">Isi</th>
                      <th className="text-left font-normal pb-0.5 w-36">Harga Jual Toko</th>
                      <th className="text-left font-normal pb-0.5 w-36">Harga Jual Cabang</th>
                      <th className="w-6" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.satuanList.map((s, i) => (
                      <tr key={i}>
                        <td className="pr-1 pb-1">
                          <input
                            className={inp}
                            list="satuan-options"
                            value={s.satuan}
                            onChange={(e) => setSatuanRow(i, { satuan: e.target.value.toUpperCase() })}
                            required
                          />
                        </td>
                        <td className="pr-1 pb-1">
                          {i === 0 ? (
                            <input className={`${inp} bg-gray-100 text-gray-500`} value={1} readOnly tabIndex={-1} title="Satuan terkecil selalu ber-isi 1" />
                          ) : (
                            <input
                              type="number"
                              min="2"
                              step="any"
                              className={inp}
                              value={s.isi}
                              onChange={(e) => setSatuanRow(i, { isi: +e.target.value })}
                              required
                            />
                          )}
                        </td>
                        {(['hargaJualToko', 'hargaJualCabang'] as const).map((field) => (
                          <td key={field} className="pr-1 pb-1">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className={inp}
                              value={s[field] || ''}
                              placeholder="otomatis"
                              aria-label={`Harga jual ${field === 'hargaJualToko' ? 'toko' : 'cabang'} per ${s.satuan}`}
                              onChange={(e) => setSatuanRow(i, { [field]: +e.target.value })}
                            />
                          </td>
                        ))}
                        <td className="pb-1 text-center">
                          {i > 0 && (
                            <button
                              type="button"
                              onClick={() => removeSatuanRow(i)}
                              className="text-red-500 hover:text-red-700 px-1"
                              title="Hapus satuan"
                            >
                              ✕
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <datalist id="satuan-options">
                  {SATUAN_LIST.map((s) => <option key={s} value={s} />)}
                </datalist>
                <button
                  type="button"
                  onClick={addSatuanRow}
                  className="mt-1 text-xs text-blue-600 hover:text-blue-800 font-medium"
                >
                  + Tambah satuan
                </button>
                <p className="mt-1 text-[11px] text-gray-500 leading-snug">
                  Baris pertama = satuan terkecil (isi 1, stok dihitung dalam satuan ini).
                  Isi satuan lain dalam satuan terkecil, mis. DOS isi 40 = 40 {form.satuanList[0]?.satuan || 'PCS'}.
                </p>
                <p className="mt-1 text-[11px] text-gray-500 leading-snug">
                  Harga jual per satuan boleh kosong: satuan terkecil memakai Harga Jual Toko/Cabang di
                  bagian Harga, satuan lain memakai harga satuan terkecil × isi.
                </p>
                {satuanError && <p className="mt-1 text-xs text-red-600">{satuanError}</p>}
              </fieldset>

              <fieldset className="border border-gray-300 rounded px-3 pb-3 pt-1">
                <legend className="text-xs font-semibold text-gray-600 px-1">-Harga-</legend>
                <div className="grid grid-cols-3 gap-x-4 gap-y-2">
                  <div>
                    <label className={lbl}>Harga Beli (per satuan terkecil)</label>
                    <input type="number" min="0" className={inp} value={form.hargaBeli} onChange={(e) => set('hargaBeli', +e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Harga Jual Toko</label>
                    <input type="number" min="0" className={inp} value={form.hargaJualToko} onChange={(e) => set('hargaJualToko', +e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Harga Jual Partai</label>
                    <input type="number" min="0" className={inp} value={form.hargaJualPartai} onChange={(e) => set('hargaJualPartai', +e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Harga Jual Cabang</label>
                    <input type="number" min="0" className={inp} value={form.hargaJualCabang} onChange={(e) => set('hargaJualCabang', +e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Stok</label>
                    <input type="number" className={inp} value={form.stok} onChange={(e) => set('stok', +e.target.value)} />
                  </div>
                </div>
              </fieldset>
            </div>

            {/* Diskon & Supplier side by side */}
            <div className="grid grid-cols-2 gap-3">
              <fieldset className="border border-gray-300 rounded px-3 pb-3 pt-1">
                <legend className="text-xs font-semibold text-gray-600 px-1">-Diskon dan Point-</legend>
                <div className="space-y-2">
                  <div>
                    <label className={lbl}>Diskon (%)</label>
                    <input type="number" min="0" max="100" className={inp} value={form.diskon} onChange={(e) => set('diskon', +e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Point Member</label>
                    <input type="number" min="0" className={inp} value={form.pointMember} onChange={(e) => set('pointMember', +e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Point Karyawan</label>
                    <input type="number" min="0" className={inp} value={form.pointKaryawan} onChange={(e) => set('pointKaryawan', +e.target.value)} />
                  </div>
                </div>
              </fieldset>

              <fieldset className="border border-gray-300 rounded px-3 pb-3 pt-1">
                <legend className="text-xs font-semibold text-gray-600 px-1">-Supplier dan Pajak-</legend>
                <div className="space-y-2">
                  <div>
                    <label className={lbl}>Tgl Beli</label>
                    <input type="date" className={inp} value={form.tglBeli} onChange={(e) => set('tglBeli', e.target.value)} />
                  </div>
                  <div>
                    <label className={lbl}>Supplier</label>
                    <input className={inp} value={form.supplier} onChange={(e) => set('supplier', e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={lbl}>Stok Min</label>
                      <input type="number" min="0" className={inp} value={form.stokMinimum} onChange={(e) => set('stokMinimum', +e.target.value)} />
                    </div>
                    <div>
                      <label className={lbl}>Stok Maks</label>
                      <input type="number" min="0" className={inp} value={form.stokMaksimum} onChange={(e) => set('stokMaksimum', +e.target.value)} />
                    </div>
                  </div>
                </div>
              </fieldset>
            </div>
          </div>

          {/* Footer buttons */}
          <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-200 bg-gray-50 sticky bottom-0">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-xs font-medium px-5 py-2 rounded shadow"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16v2a2 2 0 01-2 2H5a2 2 0 01-2-2v-2M12 12V4m0 0L8 8m4-4l4 4" />
              </svg>
              {saving ? 'Menyimpan...' : 'Simpan [F8]'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 bg-red-500 hover:bg-red-600 text-white text-xs font-medium px-5 py-2 rounded shadow"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
              Keluar [ESC]
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
