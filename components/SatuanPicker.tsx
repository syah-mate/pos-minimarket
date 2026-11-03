'use client';

import { useEffect, useRef, useState } from 'react';
import type { SatuanItem } from '@/lib/satuan';

const fmt = (n: number) => new Intl.NumberFormat('id-ID').format(Math.round(n));

/**
 * Pemilih satuan untuk satu baris transaksi. Bisa dipakai penuh dengan keyboard:
 *   ↑ / ↓   pindah pilihan
 *   1–9     pilih langsung satuan ke-n
 *   Enter   pilih
 *   Esc     batal
 *
 * Listener dipasang di fase capture `window` dan menghentikan propagasi, supaya
 * handler keyboard grid transaksi (juga di `window`) tidak ikut memproses tombol
 * selama pemilih terbuka.
 */
export default function SatuanPicker({
  namaBarang,
  satuanList,
  current,
  hargaLabel,
  hargaPerPcs,
  onSelect,
  onClose,
}: {
  namaBarang: string;
  satuanList: SatuanItem[];
  current?: string;
  hargaLabel: string;
  /** Harga per satuan terkecil; harga tiap satuan = hargaPerPcs × isi. */
  hargaPerPcs: number;
  onSelect: (s: SatuanItem) => void;
  onClose: () => void;
}) {
  const initial = Math.max(0, satuanList.findIndex(s => s.satuan === current));
  const [index, setIndex] = useState(initial);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);

  // Referensi terbaru untuk listener yang dipasang sekali.
  const stateRef = useRef({ index, satuanList, onSelect, onClose });
  useEffect(() => {
    stateRef.current = { index, satuanList, onSelect, onClose };
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'F8') return; // simpan transaksi tetap diteruskan
      // Semua tombol lain milik pemilih selama ia terbuka.
      e.preventDefault();
      e.stopImmediatePropagation();
      const { index: i, satuanList: list, onSelect: select, onClose: close } = stateRef.current;
      if (e.key === 'ArrowDown') setIndex(Math.min(list.length - 1, i + 1));
      else if (e.key === 'ArrowUp') setIndex(Math.max(0, i - 1));
      else if (e.key === 'Enter') { if (list[i]) select(list[i]); }
      else if (e.key === 'Escape') close();
      else if (/^[1-9]$/.test(e.key) && list[Number(e.key) - 1]) select(list[Number(e.key) - 1]);
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-white rounded shadow-xl w-100" onClick={e => e.stopPropagation()}>
        <div className="bg-blue-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH SATUAN — {namaBarang}</span>
          <button onClick={onClose} className="hover:text-red-300">✕</button>
        </div>
        <div className="p-4">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-blue-600 text-white">
              <tr>
                <th className="px-2 py-2 text-center border border-blue-500 w-8">#</th>
                <th className="px-3 py-2 text-left border border-blue-500">SATUAN</th>
                <th className="px-3 py-2 text-right border border-blue-500">ISI</th>
                <th className="px-3 py-2 text-right border border-blue-500">{hargaLabel}</th>
              </tr>
            </thead>
            <tbody>
              {satuanList.map((s, i) => (
                <tr
                  key={s.satuan}
                  ref={i === index ? selectedRowRef : undefined}
                  className={`cursor-pointer border-b ${i === index ? 'bg-blue-500 text-white' : 'hover:bg-blue-100'}`}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => onSelect(s)}
                >
                  <td className="px-2 py-2 border border-gray-200 text-center">{i + 1}</td>
                  <td className="px-3 py-2 border border-gray-200 font-semibold">
                    {s.satuan}
                    {s.satuan === current && <span className="ml-1 text-xs font-normal opacity-75">(saat ini)</span>}
                  </td>
                  <td className="px-3 py-2 border border-gray-200 text-right">{s.isi}</td>
                  <td className="px-3 py-2 border border-gray-200 text-right">{fmt(hargaPerPcs * s.isi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-gray-500">↑/↓ pilih · Enter ok · 1–9 pilih langsung · Esc batal</p>
        </div>
      </div>
    </div>
  );
}
