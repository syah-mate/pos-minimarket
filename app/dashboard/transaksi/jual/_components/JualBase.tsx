'use client';

import { Fragment, useEffect, useRef, useState, useCallback, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import BarangModal, { BarangInput, EMPTY_FORM } from '@/components/BarangModal';
import { usePembeliSearch, type PembeliOption } from '@/app/hooks/usePembeliSearch';
import { useInfiniteSearch } from '@/app/hooks/useInfiniteSearch';
import InfiniteScroll from '@/components/InfiniteScroll';
import ReceiptViewer from '@/components/ReceiptViewer';
import PembayaranModal from '@/components/PembayaranModal';
import SatuanPicker from '@/components/SatuanPicker';
import { getSatuanList, hargaJualSatuan, type SatuanItem } from '@/lib/satuan';
import type { ReceiptData } from '@/types/receipt';
import { FiChevronDown, FiChevronRight, FiPrinter } from 'react-icons/fi';
import { buatIdemKey } from '@/lib/idemKey';

// ─── Types ─────────────────────────────────────────────────────────────────────

export type JenisJual = 'toko' | 'partai' | 'cabang';

interface BarangOption {
  _id: string;
  kode: string;
  nama: string;
  satuanJual: string;
  satuanBeli?: string;
  isi?: number;
  satuanList?: SatuanItem[];
  hargaJual: number;
  hargaJualToko: number;
  hargaJualPartai: number;
  hargaJualCabang: number;
  stok: number;
  lokasi: string;
  diskon: number;
}

interface KasOption {
  _id: string;
  kode: string;
  nama: string;
  saldo: number;
}

interface KaryawanOption {
  _id: string;
  kode: string;
  nama: string;
}

interface CabangOption {
  _id: string;
  kodeCabang: string;
  namaCabang: string;
  alamatCabang: string;
}

interface ItemRow {
  _key: string;
  barangId: string;
  namaBarang: string;
  satuan: string;
  /** Isi satuan dalam satuan terkecil; stok berkurang `qty * isi`. */
  isi: number;
  stok: number;
  lokasi: string;
  qty: number;
  harga: number;
  discPct: number;
  discRp: number;
  subtotal: number;
}

type PembayaranType = 'Cash' | 'Kredit' | '1 Minggu' | '2 Minggu' | '3 Minggu' | '4 Minggu' | 'Custom';

interface JualDoc {
  _id: string;
  refNo: string;
  tanggal: string;
  jenis: JenisJual;
  pelangganKode: string;
  pelangganNama: string;
  pelangganAlamat: string;
  operator: string;
  grandTotal: number;
  pembayaran: string;
  jatuhTempo: string | null;
  keterangan: string;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

// Picker barang dimuat per halaman (infinite scroll). `fields=picker` memangkas
// ~10 field yang tidak dipakai, `count=0` membuang countDocuments yang memindai
// seluruh koleksi di setiap ketikan.
const BARANG_PAGE_SIZE = 25;
const buildBarangUrl = (q: string, page: number, deep: boolean) =>
  `/api/barang?q=${encodeURIComponent(q)}&page=${page}&limit=${BARANG_PAGE_SIZE}` +
  `&fields=picker&count=0${deep ? '&deep=1' : ''}`;

const fmt = (n: number) => new Intl.NumberFormat('id-ID').format(Math.round(n));

/** Harga jual default di master (per satuan terkecil), sesuai jenis penjualan. */
function hargaDefault(b: BarangOption, jenis: JenisJual) {
  return jenis === 'toko'
    ? (b.hargaJualToko || b.hargaJual)
    : jenis === 'partai'
    ? (b.hargaJualPartai || b.hargaJual)
    : (b.hargaJualCabang || b.hargaJual);
}

const FIELD_HARGA = { toko: 'hargaJualToko', cabang: 'hargaJualCabang' } as const;

/** Harga master 1 satuan `sat`. Partai selalu memakai harga partai × isi. */
function hargaMaster(b: BarangOption, sat: SatuanItem, jenis: JenisJual) {
  const dasar = hargaDefault(b, jenis);
  if (jenis === 'partai') return dasar * sat.isi;
  return hargaJualSatuan(b, sat, FIELD_HARGA[jenis], dasar);
}

function toDateInput(d: Date | string) {
  const dt = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
}

function todayStr() { return toDateInput(new Date()); }

function emptyRow(): ItemRow {
  return {
    _key: Math.random().toString(36).slice(2),
    barangId: '', namaBarang: '', satuan: '', isi: 1, stok: 0, lokasi: '',
    qty: 0, harga: 0, discPct: 0, discRp: 0, subtotal: 0,
  };
}

function computeSubtotal(row: ItemRow) {
  return Math.max(0, row.qty * row.harga - row.discRp);
}

function ensureEmptyLastRow(rows: ItemRow[]) {
  if (rows.length === 0 || rows[rows.length - 1].barangId !== '') {
    return [...rows, emptyRow()];
  }
  return rows;
}

// ─── Pelanggan Picker ──────────────────────────────────────────────────────────

function PelangganPicker({ onSelect, onClose }: {
  onSelect: (p: PembeliOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { list, loading, search, searchNow } = usePembeliSearch();

  useEffect(() => { inputRef.current?.focus(); searchNow(''); }, [searchNow]);

  const [sorot, setSorot] = useState(0);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSorot(i => Math.min(i + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSorot(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!loading && list[sorot]) onSelect(list[sorot]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-175 max-h-[80vh] flex flex-col">
        <div className="bg-green-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH PELANGGAN / CABANG</span>
          <button onClick={onClose} aria-label="Tutup" className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b">
          <input ref={inputRef} value={q}
            onChange={e => { setQ(e.target.value); setSorot(0); search(e.target.value); }}
            onKeyDown={handleKeyDown}
            placeholder="Cari nama / kode / alamat pelanggan atau cabang..."
            className="border rounded px-2 py-1 text-sm w-full" />
        </div>
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-green-600 text-white sticky top-0">
              <tr>{['JENIS','KODE','NAMA','ALAMAT','TELP','DISKON%','PIUTANG'].map(h =>
                <th key={h} className="px-2 py-1 text-left border border-green-500">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="text-center py-6 text-gray-400">Memuat...</td></tr>}
              {!loading && list.map((p, i) => (
                <tr key={p._id} onClick={() => onSelect(p)}
                  ref={i === sorot ? el => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                  // Mouse & keyboard berbagi satu sorotan.
                  onMouseMove={() => setSorot(i)}
                  className={`cursor-pointer ${i === sorot ? 'bg-green-300' : i % 2 === 0 ? 'bg-white' : 'bg-green-50'}`}>
                  <td className={`px-2 py-1 border border-gray-200 font-semibold ${p.sumber === 'cabang' ? 'text-blue-700' : 'text-gray-600'}`}>
                    {p.sumber === 'cabang' ? 'CABANG' : 'PELANGGAN'}
                  </td>
                  <td className="px-2 py-1 border border-gray-200">{p.kode}</td>
                  <td className="px-2 py-1 border border-gray-200">{p.nama}</td>
                  <td className="px-2 py-1 border border-gray-200">{p.alamat}</td>
                  <td className="px-2 py-1 border border-gray-200">{p.telp}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{p.diskonPenjualan ?? '-'}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{fmt(p.saldoPiutang)}</td>
                </tr>
              ))}
              {!loading && list.length === 0 && <tr><td colSpan={7} className="text-center py-6 text-gray-400 italic">Tidak ada data</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Kas Picker ────────────────────────────────────────────────────────────────

function KasPicker({ onSelect, onClose }: {
  onSelect: (k: KasOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<KasOption[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    fetch('/api/kas').then(r => r.json()).then(setList);
  }, []);

  const filtered = list.filter(k =>
    k.nama.toLowerCase().includes(q.toLowerCase()) || k.kode.toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-112.5 max-h-[60vh] flex flex-col">
        <div className="bg-green-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH KAS</span>
          <button onClick={onClose} aria-label="Tutup" className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b">
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)}
            placeholder="Cari kode / nama..." className="border rounded px-2 py-1 text-sm w-full" />
        </div>
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-green-600 text-white sticky top-0">
              <tr>{['KODE','NAMA','SALDO'].map(h =>
                <th key={h} className="px-2 py-1 text-left border border-green-500">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {filtered.map((k, i) => (
                <tr key={k._id} onClick={() => onSelect(k)}
                  className={`cursor-pointer hover:bg-green-100 ${i % 2 === 0 ? 'bg-white' : 'bg-green-50'}`}>
                  <td className="px-2 py-1 border border-gray-200">{k.kode}</td>
                  <td className="px-2 py-1 border border-gray-200">{k.nama}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{fmt(k.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Karyawan Picker ───────────────────────────────────────────────────────────

function KaryawanPicker({ onSelect, onClose }: {
  onSelect: (k: KaryawanOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<KaryawanOption[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    fetch('/api/karyawan').then(r => r.json()).then(setList);
  }, []);

  const filtered = list.filter(k =>
    k.nama.toLowerCase().includes(q.toLowerCase()) || k.kode.toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-100 max-h-[60vh] flex flex-col">
        <div className="bg-green-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH SPG / KARYAWAN</span>
          <button onClick={onClose} aria-label="Tutup" className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b">
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)}
            placeholder="Cari kode / nama..." className="border rounded px-2 py-1 text-sm w-full" />
        </div>
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-green-600 text-white sticky top-0">
              <tr>{['KODE','NAMA'].map(h =>
                <th key={h} className="px-2 py-1 text-left border border-green-500">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {filtered.map((k, i) => (
                <tr key={k._id} onClick={() => onSelect(k)}
                  className={`cursor-pointer hover:bg-green-100 ${i % 2 === 0 ? 'bg-white' : 'bg-green-50'}`}>
                  <td className="px-2 py-1 border border-gray-200">{k.kode}</td>
                  <td className="px-2 py-1 border border-gray-200">{k.nama}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Barang Picker ─────────────────────────────────────────────────────────────

function BarangPicker({ jenis, initialQ = '', onSelect, onClose, onAddBarang, refreshKey }: {
  jenis: JenisJual;
  /** Teks awal pencarian (dari kolom nama barang di kasir). */
  initialQ?: string;
  onSelect: (b: BarangOption) => void;
  onClose: () => void;
  onAddBarang: () => void;
  refreshKey: number;
}) {
  const [q, setQ] = useState(initialQ);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);
  // Scroll akibat navigasi keyboard tidak boleh memindahkan baris terpilih lewat
  // onMouseEnter baris yang kebetulan lewat di bawah kursor.
  const keyboardNavRef = useRef(false);
  const barang = useInfiniteSearch<BarangOption>(buildBarangUrl, initialQ);
  const { list, loading, generation, search, searchNow, flushPending, loadMore } = barang;

  // Buka dengan teks yang sudah diketik di kolom nama barang kasir, supaya
  // tidak perlu mengetik ulang. Kursor di akhir teks untuk lanjut mempersempit.
  useEffect(() => {
    const el = inputRef.current;
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  }, []);

  // Refetch when refreshKey changes
  useEffect(() => {
    if (refreshKey > 0) searchNow(q);
  }, [refreshKey]);

  // Reset selection hanya pada pencarian baru — bukan saat halaman berikutnya
  // di-append, supaya highlight tidak melompat balik ke baris pertama.
  useEffect(() => {
    setSelectedIndex(0);
  }, [generation]);

  // Scroll selected row into view
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setSelectedIndex(prev => {
        // Menavigasi sampai dasar daftar ikut memicu halaman berikutnya, supaya
        // pengguna keyboard tidak mentok di baris ke-25.
        if (prev >= list.length - 2) loadMore();
        return Math.min(prev + 1, list.length - 1);
      });
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setSelectedIndex(prev => Math.max(prev - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Barcode scanner mengetik sangat cepat lalu menekan Enter. Kalau masih ada
      // query tertunda, jalankan dulu — jangan memilih baris hasil ketikan lama.
      if (flushPending(q)) return;
      if (list.length > 0 && list[selectedIndex]) {
        onSelect(list[selectedIndex]);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-200 max-h-[80vh] flex flex-col">
        <div className="bg-green-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH BARANG</span>
          <button onClick={onClose} aria-label="Tutup" className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b flex gap-2">
          <input ref={inputRef} value={q}
            onChange={e => { setQ(e.target.value); search(e.target.value); }}
            onKeyDown={handleInputKeyDown}
            placeholder="Scan barcode, atau ketik kode / nama barang..."
            className="border rounded px-2 py-1 text-sm flex-1" />
          <button
            onClick={onAddBarang}
            className="px-3 py-1 bg-green-600 hover:bg-green-700 text-white text-xs font-medium rounded whitespace-nowrap"
          >
            + Tambah Barang Baru
          </button>
        </div>
        <InfiniteScroll source={barang} preloadMargin="120px" className="flex-1">
          <table
            onMouseMove={() => { keyboardNavRef.current = false; }}
            className="w-full text-xs border-collapse"
          >
            <thead className="bg-green-600 text-white sticky top-0">
              <tr>{['KODE','NAMA BARANG','SATUAN','STOK','LOKASI',
                jenis === 'toko' ? 'HRG JUAL TOKO' : jenis === 'partai' ? 'HRG JUAL PARTAI' : 'HRG JUAL CABANG',
                'DISKON%'].map(h =>
                <th key={h} className="px-2 py-1 text-left border border-green-500 whitespace-nowrap">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="text-center py-6 text-gray-400">Memuat...</td></tr>}
              {!loading && list.map((b, i) => {
                const harga = hargaMaster(b, getSatuanList(b)[0], jenis);
                const isSelected = i === selectedIndex;
                return (
                  <tr key={b._id} ref={isSelected ? selectedRowRef : null}
                    onClick={() => onSelect(b)}
                    onMouseEnter={() => { if (!keyboardNavRef.current) setSelectedIndex(i); }}
                    className={`cursor-pointer ${isSelected ? 'bg-green-300 font-semibold' : i % 2 === 0 ? 'bg-white hover:bg-green-100' : 'bg-green-50 hover:bg-green-100'} ${b.stok <= 0 ? 'text-orange-500' : ''}`}>
                    <td className="px-2 py-1 border border-gray-200">{b.kode}</td>
                    <td className="px-2 py-1 border border-gray-200">{b.nama}</td>
                    <td className="px-2 py-1 border border-gray-200">{b.satuanJual}</td>
                    <td className="px-2 py-1 border border-gray-200 text-right">{b.stok}</td>
                    <td className="px-2 py-1 border border-gray-200">{b.lokasi}</td>
                    <td className="px-2 py-1 border border-gray-200 text-right">{fmt(harga)}</td>
                    <td className="px-2 py-1 border border-gray-200 text-right">{b.diskon}</td>
                  </tr>
                );
              })}
              {!loading && list.length === 0 && <tr><td colSpan={7} className="text-center py-6 text-gray-400 italic">Tidak ada data</td></tr>}
            </tbody>
          </table>
        </InfiniteScroll>
      </div>
    </div>
  );
}

// ─── Cabang Picker ─────────────────────────────────────────────────────────────

function CabangPicker({ onSelect, onClose }: {
  onSelect: (c: CabangOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<CabangOption[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    fetch('/api/cabang').then(r => r.json()).then(setList);
  }, []);

  const filtered = list.filter(c =>
    c.namaCabang.toLowerCase().includes(q.toLowerCase()) ||
    c.kodeCabang.toLowerCase().includes(q.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-112.5 max-h-[60vh] flex flex-col">
        <div className="bg-green-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH CABANG</span>
          <button onClick={onClose} aria-label="Tutup" className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b">
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)}
            placeholder="Cari kode / nama cabang..." className="border rounded px-2 py-1 text-sm w-full" />
        </div>
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-green-600 text-white sticky top-0">
              <tr>{['KODE', 'NAMA CABANG', 'ALAMAT'].map(h =>
                <th key={h} className="px-2 py-1 text-left border border-green-500">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {filtered.map((c, i) => (
                <tr key={c._id} onClick={() => onSelect(c)}
                  className={`cursor-pointer hover:bg-green-100 ${i % 2 === 0 ? 'bg-white' : 'bg-green-50'}`}>
                  <td className="px-2 py-1 border border-gray-200">{c.kodeCabang}</td>
                  <td className="px-2 py-1 border border-gray-200">{c.namaCabang}</td>
                  <td className="px-2 py-1 border border-gray-200">{c.alamatCabang}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={3} className="text-center py-6 text-gray-400 italic">Tidak ada data</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Number Cell ───────────────────────────────────────────────────────────────

function NumberCell({ value, onChange, onNavigate, bufferStr }: {
  value: number;
  onChange: (v: number) => void;
  onNavigate?: (dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => void;
  bufferStr?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus when entering edit mode
  useEffect(() => {
    if (editing) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [editing]);

  function commitAndClose() {
    onChange(parseFloat(raw) || 0);
    setEditing(false);
  }

  const showBuffer = bufferStr && bufferStr.length > 0;

  return editing ? (
    <input ref={inputRef} type="number" value={raw}
      onChange={e => setRaw(e.target.value)}
      onBlur={() => commitAndClose()}
      onKeyDown={e => {
        if (e.key === 'Enter') { commitAndClose(); return; }
        if (e.key === 'Escape') { e.preventDefault(); setEditing(false); return; }
        // Arrow keys: commit value + close + let parent navigate
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          commitAndClose();
          onNavigate?.(e.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight');
          return;
        }
      }}
      className="w-full text-right bg-yellow-100 border border-orange-400 outline-none text-xs px-1 rounded" />
  ) : (
    <span className={`block text-right cursor-pointer text-xs px-1 select-none rounded ${showBuffer ? 'text-blue-700 font-bold' : ''}`}
      onClick={() => { setRaw(String(value || '')); setEditing(true); }}>
      {showBuffer ? bufferStr : value === 0 ? '' : fmt(value)}
    </span>
  );
}

// ─── Constants ─────────────────────────────────────────────────────────────────

const EDITABLE_COLS = [1, 2, 3, 4, 5, 6]; // namaBarang, satuan, qty, harga, discPct, discRp
const SATUAN_COL = 2;
// Kolom yang menerima ketikan angka langsung (tanpa nama barang & satuan).
const NUMBER_COLS = EDITABLE_COLS.filter(c => c !== 1 && c !== SATUAN_COL);

// Nama item di struk: sertakan satuan bila bukan satuan terkecil, supaya
// "2 x Rp80.000" jelas per DOS, bukan per PCS.
const receiptItemName = (nama: string, satuan: string, isi: number) =>
  isi > 1 && satuan ? `${nama} (${satuan})` : nama;

const RECEIPT_DATE_FMT: Intl.DateTimeFormatOptions = {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
};

interface ReceiptSourceDoc {
  refNo?: string;
  tanggal?: string;
  createdAt?: string;
  spg?: string;
  operator?: string;
  pelangganNama?: string;
  pembayaran?: string;
  items?: { namaBarang: string; satuan?: string; isi?: number; qty: number; harga: number; subtotal: number }[];
  subtotal?: number;
  disc?: number;
  ppn?: number;
  grandTotal?: number;
  bayar?: number;
  kembalian?: number;
  piutang?: number;
  keterangan?: string;
  saldoPiutang?: number;
}

// Bangun data struk dari dokumen transaksi tersimpan (respons simpan atau
// GET /api/transaksi-jual/:id). Tanggal transaksi disimpan tanpa jam, jadi
// jam diambil dari createdAt.
function receiptFromDoc(doc: ReceiptSourceDoc): ReceiptData {
  const items = doc.items || [];
  const sub = Number(doc.subtotal ?? items.reduce((s, it) => s + Number(it.subtotal || 0), 0));
  const discAmt = Math.round(sub * (Number(doc.disc || 0) / 100));
  const afterDisc = sub - discAmt;
  const ppnAmt = Math.round(afterDisc * (Number(doc.ppn || 0) / 100));
  const total = Math.round(Number(doc.grandTotal ?? afterDisc + ppnAmt));

  const when = new Date(doc.tanggal || doc.createdAt || Date.now());
  if (doc.createdAt && when.getHours() === 0 && when.getMinutes() === 0) {
    const c = new Date(doc.createdAt);
    when.setHours(c.getHours(), c.getMinutes());
  }

  const isKredit = !!doc.pembayaran && doc.pembayaran !== 'Cash';
  const remaining = isKredit
    // `piutang` sudah dikurangi setiap terima piutang.
    ? Math.max(0, Math.round(Number(doc.piutang ?? total)))
    : 0;

  return {
    invoiceNo: doc.refNo,
    date: when.toLocaleString('id-ID', RECEIPT_DATE_FMT),
    cashier: doc.spg || doc.operator || 'admin',
    customer: doc.pelangganNama || undefined,
    items: items.map(it => ({
      name: receiptItemName(it.namaBarang, it.satuan || '', it.isi || 1),
      qty: it.qty, price: it.harga, total: it.subtotal,
    })),
    subtotal: sub,
    discount: discAmt,
    tax: ppnAmt,
    total,
    // Bayar/Kembali hanya untuk transaksi Cash yang nominal bayarnya tercatat.
    ...(Number(doc.bayar) > 0
      ? { paid: Number(doc.bayar), ...(isKredit ? {} : { change: Number(doc.kembalian || 0) }) }
      : {}),
    totalDebt: doc.saldoPiutang,
    note: doc.keterangan || undefined,
    remaining,
    status: remaining > 0 ? 'Hutang' : 'Lunas',
  };
}

// ─── Main Component ────────────────────────────────────────────────────────────

interface JualBaseProps {
  jenis: JenisJual;
}

function JualBaseContent({ jenis }: JualBaseProps) {
  const router = useRouter();

  // List
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');

  // View
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);

  // Form header
  const [refNo, setRefNo] = useState('');
  // Identitas form baru: idemKey mencegah simpan ganda; refNo = nomor saran server, untuk
  // mengetahui apakah pengguna menggantinya.
  const formBaruRef = useRef({ idemKey: '', refNo: '' });
  const [tanggal, setTanggal] = useState(todayStr());
  const [pelangganId, setPelangganId] = useState('');
  const [pelangganKode, setPelangganKode] = useState('');
  const [pelangganNama, setPelangganNama] = useState('');
  const [pelangganAlamat, setPelangganAlamat] = useState('');
  // Saldo piutang pelanggan terpilih. `piutangDiEdit` = bagian dari saldo itu yang
  // berasal dari transaksi yang sedang diedit, supaya tidak terhitung dua kali.
  const [saldoPiutang, setSaldoPiutang] = useState(0);
  const [piutangDiEdit, setPiutangDiEdit] = useState({ pelangganId: '', jumlah: 0 });
  const [kasId, setKasId] = useState('');
  const [kasKode, setKasKode] = useState('');
  const [kasNama, setKasNama] = useState('');
  const [spg, setSpg] = useState('');
  const [pembayaran, setPembayaran] = useState<PembayaranType>('Cash');
  const [tempoHari, setTempoHari] = useState(0);
  const [keterangan, setKeterangan] = useState('');
  const [disc, setDisc] = useState(0);
  const [ppn, setPpn] = useState(0);
  const [cetakNota, setCetakNota] = useState(true);

  // Popup pembayaran (muncul saat Simpan / F8). `bayarAwal` = nominal tersimpan
  // saat mengedit transaksi lama.
  const [showBayar, setShowBayar] = useState(false);
  const [bayarAwal, setBayarAwal] = useState(0);
  const [bayarError, setBayarError] = useState('');
  const showBayarRef = useRef(showBayar);
  showBayarRef.current = showBayar;

  // Baris daftar yang dibuka rincian itemnya. items undefined = masih dimuat.
  const [rincian, setRincian] = useState<{ id: string; items?: ReceiptSourceDoc['items']; gagal?: boolean } | null>(null);

  async function toggleRincian(id: string) {
    if (rincian?.id === id) { setRincian(null); return; }
    setRincian({ id });
    // Abaikan hasil bila baris lain sudah dibuka selagi menunggu.
    try {
      const res = await fetch(`/api/transaksi-jual/${id}`);
      if (!res.ok) throw new Error();
      const doc = await res.json();
      setRincian(prev => prev?.id === id ? { id, items: doc.items || [] } : prev);
    } catch {
      setRincian(prev => prev?.id === id ? { id, gagal: true } : prev);
    }
  }

  // Struk yang sedang ditampilkan di pratinjau (setelah simpan / dari daftar).
  const [receipt, setReceipt] = useState<{ data: ReceiptData | null; loading?: boolean; error?: string } | null>(null);
  const closeReceipt = useCallback(() => setReceipt(null), []);

  // Cabang
  const [cabangId, setCabangId] = useState('');
  const [cabangKode, setCabangKode] = useState('');
  const [cabangNama, setCabangNama] = useState('');

  // Items
  const [items, setItems] = useState<ItemRow[]>([emptyRow()]);
  const [activeRow, setActiveRow] = useState(0);
  const [activeCol, setActiveCol] = useState(1); // 1 = nama barang

  // Ref for latest items (used by keyboard handler)
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Number input buffer for multi-digit typing
  const [numberBuffer, setNumberBuffer] = useState<{ row: number; col: number; str: string } | null>(null);
  const numberBufferRef = useRef(numberBuffer);
  numberBufferRef.current = numberBuffer;

  // Apply a buffer value to the actual item (called on each keystroke for real-time totals)
  const applyBufferValue = useCallback((rowIdx: number, col: number, val: number) => {
    const row = itemsRef.current[rowIdx];
    if (!row?.barangId) return;

    if (col === 3) { // qty
      const discRp = Math.round(val * row.harga * (row.discPct / 100));
      updateItem(rowIdx, { qty: val, discRp });
    } else if (col === 4) { // harga
      const discRp = Math.round(row.qty * val * (row.discPct / 100));
      updateItem(rowIdx, { harga: val, discRp });
    } else if (col === 5) { // discPct
      updateItem(rowIdx, { discPct: val });
    } else if (col === 6) { // discRp
      updateItem(rowIdx, { discRp: val });
    }
  }, []);

  // Commit buffer to actual value
  const commitBuffer = useCallback(() => {
    const buf = numberBufferRef.current;
    if (!buf || buf.str === '') return;
    const val = parseFloat(buf.str);
    if (isNaN(val)) { setNumberBuffer(null); return; }
    applyBufferValue(buf.row, buf.col, val);
    setNumberBuffer(null);
  }, [applyBufferValue]);

  // Clear buffer when active cell changes (row or col)
  useEffect(() => {
    const buf = numberBufferRef.current;
    if (buf && (buf.row !== activeRow || buf.col !== activeCol)) {
      commitBuffer();
    }
  }, [activeRow, activeCol, commitBuffer]);

  // Pickers
  const [showPelangganPicker, setShowPelangganPicker] = useState(false);
  const [showKasPicker, setShowKasPicker] = useState(false);
  const [showBarangPicker, setShowBarangPicker] = useState(false);
  // Query awal picker barang: teks yang diketik di kolom nama barang sebelum Enter.
  const [barangPickerQ, setBarangPickerQ] = useState('');
  const [showKaryawanPicker, setShowKaryawanPicker] = useState(false);
  const [showCabangPicker, setShowCabangPicker] = useState(false);
  const [targetRow, setTargetRow] = useState(0);
  // Pemilih satuan untuk baris yang sudah berisi barang.
  const [satuanPicker, setSatuanPicker] = useState<{ row: number; barang: BarangOption } | null>(null);

  // Add barang modal
  const [showAddBarangModal, setShowAddBarangModal] = useState(false);
  const [savingBarang, setSavingBarang] = useState(false);
  const [barangRefreshKey, setBarangRefreshKey] = useState(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [scanInput, setScanInput] = useState(''); // barcode / kode typing
  const namaInputRef = useRef<HTMLInputElement>(null);

  // Clear scan input when active row changes
  useEffect(() => { setScanInput(''); }, [activeRow]);

  // Auto-focus/blur nama barang input
  useEffect(() => {
    if (showForm && activeCol === 1 && !receipt) {
      setTimeout(() => namaInputRef.current?.focus(), 50);
    } else {
      namaInputRef.current?.blur();
    }
  }, [showForm, activeRow, activeCol, refNo, receipt]);

  // ── Fetch list ─────────────────────────────────────────────────────────────

  const buildTransaksiUrl = useCallback(
    (q: string, page: number) =>
      `/api/transaksi-jual?jenis=${jenis}&q=${encodeURIComponent(q)}&page=${page}&limit=100&allDates=1`,
    [jenis]
  );
  const transaksi = useInfiniteSearch<JualDoc>(buildTransaksiUrl);

  // ── Totals ─────────────────────────────────────────────────────────────────

  const subtotal = items.reduce((s, r) => s + r.subtotal, 0);
  const discAmount = subtotal * (disc / 100);
  const afterDisc = subtotal - discAmount;
  const ppnAmount = afterDisc * (ppn / 100);
  const grandTotal = afterDisc + ppnAmount;

  // 'Kredit' = penjualan cash yang kurang bayar, jadi tetap menerima uang saat simpan.
  const terimaUang = pembayaran === 'Cash' || pembayaran === 'Kredit';

  const piutangBelumBayar = saldoPiutang
    - (piutangDiEdit.pelangganId === pelangganId ? piutangDiEdit.jumlah : 0);

  // ── Item helpers ───────────────────────────────────────────────────────────

  function updateItem(idx: number, patch: Partial<ItemRow>) {
    setItems(prev => prev.map((r, i) => {
      if (i !== idx) return r;
      const updated = { ...r, ...patch };
      if ('discPct' in patch && !('discRp' in patch)) {
        updated.discRp = Math.round(updated.qty * updated.harga * (updated.discPct / 100));
      }
      if ('discRp' in patch && !('discPct' in patch)) {
        const base = updated.qty * updated.harga;
        updated.discPct = base > 0 ? Math.round((updated.discRp / base) * 10000) / 100 : 0;
      }
      updated.subtotal = computeSubtotal(updated);
      return updated;
    }));
  }

  function deleteRow(idx: number) {
    setNumberBuffer(null);
    setScanInput('');
    const current = itemsRef.current;
    const next = current.filter((_, i) => i !== idx);
    const safe = ensureEmptyLastRow(next);
    setItems(safe);
    setActiveRow(prev => Math.min(prev, safe.length - 1));
    setActiveCol(1);
  }

  // Harga baris bila satuannya diganti ke `sat`:
  //   - satuan itu punya harga sendiri di master → harga itu;
  //   - harga baris sudah diubah kasir (beda dari master) → dikonversi per isi;
  //   - selain itu → harga master (harga satuan terkecil × isi).
  function hargaGantiSatuan(row: ItemRow, b: BarangOption, sat: SatuanItem) {
    if (row.satuan === sat.satuan) return row.harga;
    const khusus = jenis === 'partai' ? 0 : sat[FIELD_HARGA[jenis]];
    if (khusus) return khusus;
    const asal = hargaMaster(b, { satuan: row.satuan, isi: row.isi || 1 }, jenis);
    const diubahKasir = Math.round(row.harga) !== Math.round(asal);
    return Math.round(diubahKasir ? (row.harga / (row.isi || 1)) * sat.isi : hargaMaster(b, sat, jenis));
  }

  // Barang baru masuk dengan satuan terkecil (isi 1) supaya scan tetap cepat.
  // Satuan diganti lewat kolom SATUAN (panah ke kolom itu lalu Enter, atau klik).
  function applyBarangToRow(idx: number, b: BarangOption) {
    const sat = getSatuanList(b)[0];
    const harga = hargaMaster(b, sat, jenis);
    const discPct = b.diskon;
    const qty = 1;
    const discRp = Math.round(qty * harga * (discPct / 100));
    setItems(prev => prev.map((r, i) => i !== idx ? r : {
      ...r,
      barangId: b._id, namaBarang: b.nama,
      satuan: sat.satuan, isi: sat.isi, stok: b.stok, lokasi: b.lokasi,
      qty, harga, discPct, discRp,
      subtotal: Math.max(0, qty * harga - discRp),
    }));
  }

  // Buka pemilih satuan untuk baris `idx`. Data barang diambil ulang supaya
  // daftar satuan selalu yang terbaru dari master.
  async function openSatuanPicker(idx: number) {
    const row = itemsRef.current[idx];
    if (!row?.barangId) return;
    commitBuffer();
    setActiveRow(idx); setActiveCol(SATUAN_COL);
    const res = await fetch(`/api/barang/${row.barangId}`);
    if (!res.ok) return;
    const b: BarangOption = await res.json();
    setSatuanPicker({ row: idx, barang: b });
  }

  // Ganti satuan baris. Harga mengikuti hargaGantiSatuan(); qty & diskon % tetap.
  function handleSelectSatuan(sat: SatuanItem) {
    const picker = satuanPicker;
    setSatuanPicker(null);
    if (!picker) return;
    const row = itemsRef.current[picker.row];
    if (!row?.barangId || row.satuan === sat.satuan) return;
    updateItem(picker.row, {
      satuan: sat.satuan,
      isi: sat.isi,
      harga: hargaGantiSatuan(row, picker.barang, sat),
      discPct: row.discPct, // hitung ulang diskon Rp dari harga baru
    });
  }

  function addBarangToForm(idx: number, b: BarangOption) {
    const current = itemsRef.current;
    // Scan ulang barang yang sama menambah qty baris satuan terkecilnya.
    const smallest = getSatuanList(b)[0].satuan;
    const existingIdx = current.findIndex(r => r.barangId === b._id && r.satuan === smallest);
    if (existingIdx !== -1) {
      const existing = current[existingIdx];
      updateItem(existingIdx, { qty: existing.qty + 1, discPct: existing.discPct });
      setActiveRow(idx);
      setActiveCol(1);
      setNumberBuffer(null);
      setScanInput('');
      return;
    }
    applyBarangToRow(idx, b);
    setItems(prev => {
      const next = ensureEmptyLastRow(prev);
      setActiveRow(Math.min(idx + 1, next.length - 1));
      return next;
    });
    setActiveCol(1);
    setNumberBuffer(null);
    setScanInput('');
  }

  // ── Open new form ──────────────────────────────────────────────────────────

  async function openNewForm() {
    const today = todayStr();
    const [refRes, kasRes] = await Promise.all([
      fetch(`/api/transaksi-jual?action=next-ref&date=${today}`),
      fetch('/api/kas?q=KAS+TOKO'),
    ]);
    const { refNo: nr } = await refRes.json();
    const kasList: KasOption[] = await kasRes.json();
    const defaultKas = kasList.find(k => k.nama.toUpperCase() === 'KAS TOKO') ?? kasList[0] ?? null;
    formBaruRef.current = { idemKey: buatIdemKey(), refNo: nr };
    setEditId(null); setRefNo(nr); setTanggal(today);
    setPelangganId(''); setPelangganKode(''); setPelangganNama(''); setPelangganAlamat('');
    setSaldoPiutang(0); setPiutangDiEdit({ pelangganId: '', jumlah: 0 });
    setKasId(defaultKas?._id ?? ''); setKasKode(defaultKas?.kode ?? ''); setKasNama(defaultKas?.nama ?? '');
    setCabangId(''); setCabangKode(''); setCabangNama('');
    setSpg(''); setPembayaran('Cash'); setTempoHari(0); setKeterangan('');
    setDisc(0); setPpn(0); setCetakNota(true); setBayarAwal(0);
    setItems([emptyRow()]); setActiveRow(0); setActiveCol(1); setNumberBuffer(null); setError('');
    setShowForm(true);
  }

  // ── Open edit form ─────────────────────────────────────────────────────────

  async function openEditForm(id: string) {
    const res = await fetch(`/api/transaksi-jual/${id}`);
    const doc = await res.json();
    setEditId(id); setRefNo(doc.refNo); setTanggal(toDateInput(doc.tanggal));
    setPelangganId(doc.pelangganId || ''); setPelangganKode(doc.pelangganKode || '');
    setPelangganNama(doc.pelangganNama || ''); setPelangganAlamat(doc.pelangganAlamat || '');
    setSaldoPiutang(doc.saldoPiutang || 0);
    setPiutangDiEdit({ pelangganId: doc.pelangganId || '', jumlah: doc.piutang || 0 });
    setKasId(doc.kasId || ''); setKasKode(doc.kasKode || ''); setKasNama(doc.kasNama || '');
    setCabangId(doc.cabangId || ''); setCabangKode(doc.cabangKode || ''); setCabangNama(doc.cabangNama || '');
    setSpg(doc.spg || ''); setPembayaran((doc.pembayaran as PembayaranType) || 'Cash');
    setTempoHari(doc.tempoHari || 0);
    setKeterangan(doc.keterangan || '');
    setDisc(doc.disc || 0); setPpn(doc.ppn || 0); setCetakNota(doc.cetakNota ?? true);
    setBayarAwal(Number(doc.bayar) || 0);
    const loadedItems: ItemRow[] = (doc.items || []).map((it: Omit<ItemRow, '_key'>) => ({
      ...it, isi: it.isi || 1, _key: Math.random().toString(36).slice(2),
    }));
    setItems(ensureEmptyLastRow(loadedItems));
    setActiveRow(0); setActiveCol(1); setNumberBuffer(null); setError(''); setShowForm(true);
  }

  // ── Picker callbacks ───────────────────────────────────────────────────────

  function handleSelectPelanggan(p: PembeliOption) {
    setPelangganId(p._id); setPelangganKode(p.kode);
    setPelangganNama(p.nama); setPelangganAlamat(p.alamat);
    setSaldoPiutang(p.saldoPiutang || 0);
    setShowPelangganPicker(false);
  }

  function handleSelectKas(k: KasOption) {
    setKasId(k._id); setKasKode(k.kode); setKasNama(k.nama);
    setShowKasPicker(false);
  }

  function handleSelectKaryawan(k: KaryawanOption) {
    setSpg(k.nama); setShowKaryawanPicker(false);
  }

  function handleSelectCabang(c: CabangOption) {
    setCabangId(c._id); setCabangKode(c.kodeCabang); setCabangNama(c.namaCabang);
    setShowCabangPicker(false);
  }

  function handleSelectBarang(b: BarangOption) {
    addBarangToForm(targetRow, b);
    setShowBarangPicker(false);
  }

  // ── Add barang handler ──────────────────────────────────────────────────

  async function handleSaveBarang(data: BarangInput) {
    setSavingBarang(true);
    try {
      const res = await fetch('/api/barang', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const err = await res.json();
        alert(err.message || 'Gagal menambah barang');
        return;
      }
      setShowAddBarangModal(false);
      setBarangRefreshKey(prev => prev + 1);
    } finally {
      setSavingBarang(false);
    }
  }

  // ── Save ───────────────────────────────────────────────────────────────────

  // Simpan (tombol / F8): validasi form, lalu buka popup pembayaran. Transaksi
  // baru benar-benar disimpan dari tombol di popup (simpanTransaksi).
  function handleSave() {
    setError('');
    const validItems = items.filter(r => r.barangId && r.qty > 0);
    if (validItems.length === 0) { setError('Minimal 1 item barang harus diisi.'); return; }
    if (terimaUang && !kasId) { setError('Pilih kas penerimaan untuk pembayaran Cash.'); return; }
    setBayarError('');
    setShowBayar(true);
  }

  async function simpanTransaksi(bayar: number, kembalian: number, cetak: boolean) {
    setBayarError('');
    const validItems = items.filter(r => r.barangId && r.qty > 0);
    setSaving(true);
    try {
      const resolvedTempoHari = pembayaran === '1 Minggu' ? 7
        : pembayaran === '2 Minggu' ? 14
        : pembayaran === '3 Minggu' ? 21
        : pembayaran === '4 Minggu' ? 28
        : pembayaran === 'Custom'   ? tempoHari
        : 0;
      const caraBayar: PembayaranType = !terimaUang ? pembayaran
        : bayar < Math.round(grandTotal) ? 'Kredit' : 'Cash';
      const jatuhTempo = pembayaran !== 'Cash' && resolvedTempoHari > 0
        ? (() => { const d = new Date(tanggal); d.setDate(d.getDate() + resolvedTempoHari); return d.toISOString(); })()
        : null;
      const isEdit = !!editId;
      const body = {
        ...(isEdit ? {} : {
          idemKey: formBaruRef.current.idemKey,
          refNoManual: refNo.trim() !== '' && refNo.trim() !== formBaruRef.current.refNo,
        }),
        refNo, tanggal, jenis, pelangganId, pelangganKode, pelangganNama, pelangganAlamat,
        kasId, kasKode, kasNama, spg, pembayaran: caraBayar, tempoHari: resolvedTempoHari, jatuhTempo, keterangan,
        cabangId, cabangKode, cabangNama,
        disc, ppn, subtotal, grandTotal, cetakNota: cetak,
        bayar, kembalian,
        items: validItems.map(({ _key, ...r }) => r),
      };
      const url = isEdit ? `/api/transaksi-jual/${editId}` : '/api/transaksi-jual';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) { setBayarError(data.error || 'Gagal menyimpan.'); return; }

      setShowBayar(false);
      // Tampilkan pratinjau kuitansi 80mm; cetak lewat tombol Cetak.
      if (cetak) openReceiptDetail(data._id);

      if (isEdit) {
        setShowForm(false);
        setEditId(null);
        transaksi.refresh();
      } else {
        setSearchQ('');
        transaksi.searchNow('');
        await openNewForm();
      }
    } catch (e) {
      setBayarError((e as Error).message || 'Gagal menyimpan.');
    } finally {
      setSaving(false);
    }
  }

  // Buka struk transaksi tersimpan (dari daftar) di pratinjau. Hanya membaca
  // dokumen, TIDAK mengubah/menyimpan transaksi.
  async function openReceiptDetail(id: string) {
    setReceipt({ data: null, loading: true });
    try {
      const res = await fetch(`/api/transaksi-jual/${id}`);
      const doc = await res.json();
      if (!res.ok) throw new Error(doc.error || 'Gagal memuat transaksi.');
      setReceipt({ data: receiptFromDoc(doc) });
    } catch (e) {
      setReceipt({ data: null, error: (e as Error).message });
    }
  }

  // Popup di atas form: selagi terbuka, shortcut form tidak boleh jalan.
  // (SatuanPicker tidak termasuk; ia menahan tombolnya sendiri dan meneruskan F8.)
  const popupTerbukaRef = useRef(false);
  popupTerbukaRef.current = showPelangganPicker || showKasPicker || showKaryawanPicker
    || showCabangPicker || showBarangPicker || showAddBarangModal || !!receipt;

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  const savingRef = useRef(saving);
  savingRef.current = saving;

  // ── Delete ─────────────────────────────────────────────────────────────────

  async function handleHapus() {
    if (!selectedId) return;
    if (!confirm('Hapus transaksi ini? Stok barang akan dikembalikan.')) return;
    await fetch(`/api/transaksi-jual/${selectedId}`, { method: 'DELETE' });
    setSelectedId(null);
    transaksi.refresh();
  }

  // ── Keyboard navigation ──────────────────────────────────────────────────

  useEffect(() => {
    if (!showForm) return;

    function handleKeyDown(e: KeyboardEvent) {
      // Popup pembayaran terbuka → popup yang menangani keyboard.
      if (showBayarRef.current) return;
      // Esc yang sudah dipakai popup / sel angka jangan ikut membatalkan form.
      if (e.key === 'Escape' && e.defaultPrevented) return;
      if (popupTerbukaRef.current) {
        if (e.key === 'Escape') {
          setShowKasPicker(false);
          setShowKaryawanPicker(false);
          setShowCabangPicker(false);
          setShowPelangganPicker(false);
        }
        return;
      }
      // Escape → batal. Sebelum guard input karena fokus hampir selalu di input barang.
      if (e.key === 'Escape') {
        e.preventDefault();
        const adaItem = itemsRef.current.some(r => r.barangId);
        if (adaItem && !confirm('Batalkan transaksi ini?')) return;
        setShowForm(false);
        setEditId(null);
        return;
      }
      // F8 → Save. F12 → buka picker Kas. Dicek sebelum guard input agar tetap
      // jalan walau fokus sedang berada di input scan barcode / kolom lain.
      if (e.key === 'F8') {
        e.preventDefault();
        if (savingRef.current) return;
        handleSaveRef.current();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        setShowPelangganPicker(true);
        return;
      }
      if (e.key === 'F12') {
        e.preventDefault();
        setShowKasPicker(true);
        return;
      }

      // Don't intercept when typing in an input/select/textarea
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      // Arrow keys → commit buffer first, then navigate
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        commitBuffer();
        setActiveRow(prev => Math.max(0, prev - 1));
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        commitBuffer();
        setActiveRow(prev => Math.min(itemsRef.current.length - 1, prev + 1));
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        commitBuffer();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        setActiveCol(prev => {
          const idx = EDITABLE_COLS.indexOf(prev);
          if (idx === -1) return EDITABLE_COLS[0];
          const newIdx = Math.max(0, Math.min(EDITABLE_COLS.length - 1, idx + dir));
          return EDITABLE_COLS[newIdx];
        });
        return;
      }

      // Enter → open picker on nama barang, commit buffer on number cols
      if (e.key === 'Enter') {
        e.preventDefault();
        if (activeCol === 1) {
          commitBuffer();
          setTargetRow(activeRow);
          setBarangPickerQ('');
          setShowBarangPicker(true);
        } else if (activeCol === SATUAN_COL) {
          openSatuanPicker(activeRow);
        } else {
          // Commit buffer on number column
          commitBuffer();
        }
        return;
      }

      // Backspace → remove last char from buffer, or delete active row
      if (e.key === 'Backspace') {
        const buf = numberBufferRef.current;
        if (buf && buf.row === activeRow && buf.col === activeCol && buf.str.length > 0) {
          e.preventDefault();
          const newStr = buf.str.slice(0, -1);
          if (newStr === '') {
            setNumberBuffer(null);
            // Reset value to 0
            applyBufferValue(buf.row, buf.col, 0);
          } else {
            setNumberBuffer({ ...buf, str: newStr });
            applyBufferValue(buf.row, buf.col, parseFloat(newStr));
          }
        } else if (itemsRef.current[activeRow]?.barangId) {
          e.preventDefault();
          deleteRow(activeRow);
        }
        return;
      }

      // Number keys (0-9) or dot on number columns → append to buffer + update value
      if (/^[0-9.]$/.test(e.key) && NUMBER_COLS.includes(activeCol)) {
        e.preventDefault();
        const row = itemsRef.current[activeRow];
        if (!row?.barangId) return; // don't edit empty rows

        setNumberBuffer(prev => {
          let newStr: string;
          if (prev && prev.row === activeRow && prev.col === activeCol) {
            if (e.key === '.' && prev.str.includes('.')) return prev;
            newStr = prev.str + e.key;
          } else {
            newStr = e.key;
          }
          const val = parseFloat(newStr);
          if (!isNaN(val)) {
            applyBufferValue(activeRow, activeCol, val);
          }
          return { row: activeRow, col: activeCol, str: newStr };
        });
        return;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showForm, activeRow, activeCol, items.length]);

  // ─── Render ────────────────────────────────────────────────────────────────

  const jenisLabel = jenis === 'toko' ? 'TOKO' : jenis === 'partai' ? 'PARTAI' : 'CABANG';
  // Kolom kode/alamat pelanggan & jatuh tempo disembunyikan dari daftar
  // (datanya tetap tersimpan dan tetap bisa dicari lewat kolom Cari).
  const listCols = [
    { label: 'NO. FAKTUR', width: '13%' },
    { label: 'TANGGAL', width: '9%' },
    { label: 'NAMA PELANGGAN', width: '21%' },
    { label: 'OPERATOR', width: '12%' },
    { label: 'JUMLAH', width: '10%' },
    { label: 'PEMBAYARAN', width: '10%' },
    { label: 'KETERANGAN', width: '17%' },
  ];

  return (
    <>
      {/* ── LIST VIEW ───────────────────────────────────────────────────── */}
      {!showForm && (
        <div className="flex flex-col" style={{ height: 'calc(100vh - 185px)' }}>
          {/* Search */}
          <div className="bg-green-50 border border-green-200 px-3 py-1.5 flex items-center gap-2 shrink-0">
            <span className="text-xs text-gray-600">Cari:</span>
            <input value={searchQ}
              onChange={e => { setSearchQ(e.target.value); transaksi.search(e.target.value); }}
              placeholder="No faktur / pelanggan / keterangan..."
              className="border rounded px-2 py-0.5 text-xs flex-1 max-w-xs" />
          </div>

          {/* Table */}
          <InfiniteScroll source={transaksi} className="flex-1 border border-gray-300">
            {/* Lebar kolom tetap supaya tabel tidak bergeser saat baris baru dimuat. */}
            <table className="w-full table-fixed border-collapse text-xs min-w-[1100px] wrap-break-word">
              <thead className="sticky top-0">
                <tr className="bg-green-600 text-white">
                  {listCols.map(c => (
                    <th key={c.label} style={{ width: c.width }} className="px-2 py-1.5 text-left border border-green-500 font-semibold">{c.label}</th>
                  ))}
                  <th className="px-2 py-1.5 text-center border border-green-500 whitespace-nowrap font-semibold">STRUK</th>
                </tr>
              </thead>
              <tbody>
                {transaksi.loading && transaksi.list.length === 0 && <tr><td colSpan={listCols.length + 1} className="text-center py-10 text-gray-400">Memuat...</td></tr>}
                {transaksi.list.map((t, i) => (
                  <Fragment key={t._id}>
                  <tr
                    onClick={() => setSelectedId(t._id === selectedId ? null : t._id)}
                    onDoubleClick={() => openEditForm(t._id)}
                    className={`cursor-pointer border-b border-gray-100 hover:bg-green-50 ${selectedId === t._id ? 'bg-green-200' : i % 2 === 0 ? 'bg-white' : 'bg-green-50/40'}`}>
                    <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">{t.refNo}</td>
                    <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">
                      {t.tanggal ? new Date(t.tanggal).toLocaleDateString('id-ID') : ''}
                    </td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.pelangganNama}</td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.operator}</td>
                    <td className="px-2 py-1 border-r border-gray-200 text-right">
                      <button
                        onClick={e => { e.stopPropagation(); toggleRincian(t._id); }}
                        onDoubleClick={e => e.stopPropagation()}
                        aria-expanded={rincian?.id === t._id}
                        title="Lihat rincian item"
                        className="flex w-full items-center justify-end gap-1 hover:underline">
                        {rincian?.id === t._id
                          ? <FiChevronDown aria-hidden="true" className="h-3 w-3" />
                          : <FiChevronRight aria-hidden="true" className="h-3 w-3" />}
                        {fmt(t.grandTotal)}
                      </button>
                    </td>
                    <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">
                      {t.pembayaran === 'Cash'
                        ? <span className="text-green-700 font-semibold">Cash</span>
                        : <span className="text-orange-600 font-semibold">{t.pembayaran}</span>}
                    </td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.keterangan}</td>
                    <td className="px-2 py-1 border-r border-gray-200 text-center">
                      <button
                        onClick={e => { e.stopPropagation(); openReceiptDetail(t._id); }}
                        title="Lihat / cetak ulang struk"
                        className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700">
                        <FiPrinter className="h-3 w-3" /> Struk
                      </button>
                    </td>
                  </tr>
                  {rincian?.id === t._id && (
                    <tr className="bg-yellow-50 border-b border-gray-200">
                      <td colSpan={listCols.length + 1} className="px-6 py-2">
                        {rincian.gagal ? (
                          <span className="text-red-600">Gagal memuat rincian. Tutup lalu buka lagi.</span>
                        ) : !rincian.items ? 'Memuat...' : (
                          <table className="w-full max-w-3xl">
                            <tbody>
                              {rincian.items.map((it, n) => (
                                <tr key={n}>
                                  <td>{it.namaBarang}</td>
                                  <td className="w-20">{it.satuan}</td>
                                  <td className="text-right w-16">{it.qty}</td>
                                  <td className="text-right w-28">{fmt(it.harga)}</td>
                                  <td className="text-right w-28">{fmt(it.subtotal)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
                {!transaksi.loading && transaksi.list.length === 0 && (
                  <tr><td colSpan={listCols.length + 1} className="text-center py-16 text-gray-400 italic">&lt;No data to display&gt;</td></tr>
                )}
              </tbody>
            </table>
          </InfiniteScroll>

          {/* Bottom buttons */}
          <div className="bg-green-100 border-t border-green-300 px-3 py-1.5 flex items-center shrink-0">
            <div className="flex gap-1">
              <button onClick={openNewForm}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400">
                Tambah
              </button>
              <button onClick={() => selectedId && openEditForm(selectedId)} disabled={!selectedId}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40">
                Edit
              </button>
              <button onClick={() => selectedId && openReceiptDetail(selectedId)} disabled={!selectedId}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40">
                Struk
              </button>
              <button onClick={handleHapus} disabled={!selectedId}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40">
                Hapus
              </button>
            </div>
            <div className="ml-auto">
              <button onClick={() => router.push('/dashboard/transaksi/jual/toko')}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400">
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── FORM ────────────────────────────────────────────────────────── */}
      {showForm && (
        <div className="fixed inset-0 z-40 bg-green-50 flex flex-col" style={{ top: 120 }}>

          {/* Title tab */}
          <div className="bg-gray-200 flex items-end px-2 pt-1 gap-0.5 shrink-0 border-b border-gray-400">
            <div className="px-4 py-1 text-xs font-semibold border border-b-0 rounded-t bg-white border-gray-400 text-green-800">
              PENJUALAN {jenisLabel}
            </div>
            <div className="ml-auto flex gap-1 pb-1">
              {/* Dekorasi title bar gaya aplikasi desktop klasik — bukan kontrol
                  window sungguhan, jadi tidak diberi semantik tombol. */}
              <span aria-hidden="true" className="w-4 h-4 bg-yellow-400 rounded-sm text-[10px] flex items-center justify-center text-black">_</span>
              <span aria-hidden="true" className="w-4 h-4 bg-blue-400 rounded-sm text-[10px] flex items-center justify-center text-white">□</span>
              <button onClick={() => { setShowForm(false); setEditId(null); }} aria-label="Tutup"
                className="w-4 h-4 bg-red-500 rounded-sm text-[10px] flex items-center justify-center text-white hover:bg-red-700">✕</button>
            </div>
          </div>

          {/* Header */}
          <div className="bg-green-100 border-b border-green-300 px-4 py-2 shrink-0 flex gap-8">
            <div className="flex flex-col gap-1 min-w-105">
              {/* REF NO */}
              <div className="flex items-center gap-1">
                <span className="text-xs font-semibold w-36 shrink-0">REF NO</span>
                <input value={refNo} onChange={e => setRefNo(e.target.value)}
                  className="border bg-white px-1 py-0.5 text-xs w-36" />
                <input type="date" value={tanggal} onChange={e => setTanggal(e.target.value)}
                  className="border bg-white px-1 py-0.5 text-xs" />
              </div>
              {/* PELANGGAN */}
              <div className="flex items-center gap-1">
                <span className="text-xs font-semibold w-36 shrink-0">PELANGGAN [F10]</span>
                <input value={pelangganKode} readOnly placeholder="Kode..." onClick={() => setShowPelangganPicker(true)}
                  onKeyDown={e => { if (e.key === 'Enter') setShowPelangganPicker(true); }}
                  className="border bg-white px-1 py-0.5 text-xs w-20 cursor-pointer" />
                <input value={pelangganNama} readOnly onClick={() => setShowPelangganPicker(true)}
                  className="border bg-white px-1 py-0.5 text-xs w-44 cursor-pointer" />
              </div>
              {/* ALAMAT */}
              <div className="flex items-center gap-1">
                <span className="text-xs font-semibold w-36 shrink-0">ALAMAT PELANGGAN</span>
                <input value={pelangganAlamat} readOnly
                  className="border bg-gray-100 px-1 py-0.5 text-xs w-64" />
              </div>
              {/* KAS */}
              <div className="flex items-center gap-1">
                <span className="text-xs font-semibold w-36 shrink-0">KODE KAS [F12]</span>
                <input value={kasKode} readOnly placeholder="Klik..." onClick={() => setShowKasPicker(true)}
                  onKeyDown={e => { if (e.key === 'Enter') setShowKasPicker(true); }}
                  className="border bg-white px-1 py-0.5 text-xs w-24 cursor-pointer" />
                <span className="text-xs text-gray-600 mx-1">SPG</span>
                <input value={spg} readOnly placeholder="Pilih..." onClick={() => setShowKaryawanPicker(true)}
                  className="border bg-white px-1 py-0.5 text-xs w-32 cursor-pointer" />
              </div>
              {/* PEMBAYARAN */}
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-xs font-semibold w-36 shrink-0">PEMBAYARAN</span>
                <select value={pembayaran} onChange={e => { setPembayaran(e.target.value as PembayaranType); setTempoHari(0); }}
                  className="border bg-white px-1 py-0.5 text-xs">
                  <option value="Cash">Cash</option>
                  {pembayaran === 'Kredit' && <option value="Kredit">Kredit (kurang bayar)</option>}
                  <option value="1 Minggu">1 Minggu</option>
                  <option value="2 Minggu">2 Minggu</option>
                  <option value="3 Minggu">3 Minggu</option>
                  <option value="4 Minggu">4 Minggu</option>
                  <option value="Custom">Custom</option>
                </select>
                {pembayaran === 'Custom' && (
                  <>
                    <input type="number" min={1} value={tempoHari || ''}
                      onChange={e => setTempoHari(parseInt(e.target.value) || 0)}
                      placeholder="Hari"
                      className="border bg-white px-1 py-0.5 text-xs w-16 text-right" />
                    <span className="text-xs text-gray-500">hari</span>
                  </>
                )}
                {!terimaUang && (() => {
                  const days = pembayaran === '1 Minggu' ? 7 : pembayaran === '2 Minggu' ? 14
                    : pembayaran === '3 Minggu' ? 21 : pembayaran === '4 Minggu' ? 28 : tempoHari;
                  if (!days || !tanggal) return null;
                  const d = new Date(tanggal); d.setDate(d.getDate() + days);
                  return <span className="text-xs text-red-600 font-semibold ml-1">Jatuh: {d.toLocaleDateString('id-ID')}</span>;
                })()}
              </div>
              {/* CABANG (only for jenis cabang) */}
              {jenis === 'cabang' && (
                <div className="flex items-center gap-1">
                  <span className="text-xs font-semibold w-36 shrink-0">KODE | NAMA CABANG</span>
                  <input value={cabangKode} readOnly placeholder="Kode..." onClick={() => setShowCabangPicker(true)}
                    onKeyDown={e => { if (e.key === 'Enter') setShowCabangPicker(true); }}
                    className="border bg-white px-1 py-0.5 text-xs w-20 cursor-pointer" />
                  <input value={cabangNama} readOnly onClick={() => setShowCabangPicker(true)}
                    className="border bg-white px-1 py-0.5 text-xs w-44 cursor-pointer" />
                </div>
              )}
            </div>

            {/* Grand total */}
            <div className="flex-1 flex flex-col items-center justify-center">
              <p className="text-xs text-green-700 font-semibold tracking-widest">GRANDTOTAL</p>
              <p className="text-7xl font-bold text-green-900 leading-none mt-1">{fmt(grandTotal)}</p>
            </div>
          </div>

          {error && (
            <div className="bg-red-100 border-b border-red-400 text-red-700 text-xs px-4 py-1 shrink-0">⚠ {error}</div>
          )}

          {/* Item table */}
          <div className="flex-1 overflow-auto bg-white">
            <table className="border-collapse text-xs min-w-max w-full">
              <thead className="sticky top-0 z-10">
                <tr className="bg-green-700 text-white">
                  <th className="px-2 py-1 border border-green-600 w-8 text-center">#</th>
                  <th className="px-2 py-1 border border-green-600 text-left" style={{ minWidth: 340 }}>NAMA BARANG</th>
                  <th className="px-2 py-1 border border-green-600 w-20 text-left">SATUAN</th>
                  <th className="px-2 py-1 border border-green-600 w-16 text-right">QTY</th>
                  <th className="px-2 py-1 border border-green-600 w-28 text-right">HARGA</th>
                  <th className="px-2 py-1 border border-green-600 w-16 text-right">DSC.%</th>
                  <th className="px-2 py-1 border border-green-600 w-24 text-right">DSC.Rp</th>
                  <th className="px-2 py-1 border border-green-600 w-28 text-right">SUBTOTAL</th>
                  <th className="px-2 py-1 border border-green-600 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((row, idx) => {
                  const isActiveRow = idx === activeRow;
                  const isEmpty = !row.barangId;

                  return (
                    <tr key={row._key} onClick={() => { setActiveRow(idx); setActiveCol(1); }}
                      className={`border-b border-gray-200 ${isActiveRow && isEmpty ? 'bg-yellow-100' : isActiveRow ? 'bg-green-50' : idx % 2 === 0 ? 'bg-white' : 'bg-green-50/30'}`}>

                      <td className="px-1 py-0.5 border-r border-gray-200 text-center text-gray-400">
                        {isEmpty ? '' : idx + 1}
                      </td>

                      <td className={`border-r border-gray-200 p-0 ${isActiveRow && activeCol === 1 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <div className="relative">
                          <input ref={isActiveRow ? namaInputRef : undefined}
                            value={(isActiveRow && activeCol === 1) ? scanInput : row.namaBarang} readOnly={!isActiveRow}
                            placeholder={isActiveRow ? (isEmpty ? 'Scan Barcode, atau ketik kode atau nama barang...!!!' : row.namaBarang) : ''}
                            onChange={e => setScanInput(e.target.value)}
                            onFocus={() => { setActiveRow(idx); setActiveCol(1); }}
                            onKeyDown={async e => {
                              // Arrow keys → navigate (since input is always focused)
                              if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                commitBuffer();
                                setActiveRow(prev => Math.max(0, prev - 1));
                                return;
                              }
                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                commitBuffer();
                                setActiveRow(prev => Math.min(items.length - 1, prev + 1));
                                return;
                              }
                              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                e.preventDefault();
                                commitBuffer();
                                const dir = e.key === 'ArrowRight' ? 1 : -1;
                                setActiveCol(prev => {
                                  const idx = EDITABLE_COLS.indexOf(prev);
                                  if (idx === -1) return EDITABLE_COLS[0];
                                  const newIdx = Math.max(0, Math.min(EDITABLE_COLS.length - 1, idx + dir));
                                  return EDITABLE_COLS[newIdx];
                                });
                                return;
                              }
                              if (e.key === 'Backspace') {
                                if (!scanInput) {
                                  e.preventDefault();
                                  if (row.barangId) deleteRow(idx);
                                }
                                return;
                              }
                              if (e.key !== 'Enter') return;
                              const code = scanInput.trim();
                              if (!code) { setTargetRow(idx); setBarangPickerQ(''); setShowBarangPicker(true); return; }
                              // Try exact kode match
                              const res = await fetch('/api/barang?q=' + encodeURIComponent(code) + '&limit=5&fields=picker&count=0');
                              const json = await res.json();
                              const list: BarangOption[] = json.data || [];
                              const exact = list.find(b => b.kode.toUpperCase() === code.toUpperCase());
                              if (exact) {
                                addBarangToForm(idx, exact);
                              } else {
                                // Tidak ada kode yang persis sama → buka picker
                                // yang langsung terfilter dengan teks ketikan.
                                setTargetRow(idx);
                                setBarangPickerQ(code);
                                setShowBarangPicker(true);
                              }
                            }}
                            onClick={() => { setActiveRow(idx); setActiveCol(1); if (!isActiveRow) { setTargetRow(idx); setBarangPickerQ(''); setShowBarangPicker(true); } }}
                            className={`w-full px-2 py-0.5 bg-transparent text-gray-900 text-xs cursor-pointer outline-none ${isEmpty ? '' : 'placeholder:text-gray-900'}`} />
                          {isActiveRow && row.barangId && (
                            <div className="absolute left-0 bottom-full flex gap-0 text-[10px] z-10 pointer-events-none mb-0.5">
                              <span className="bg-orange-500 text-white px-1 py-0.5">Stok: {row.stok} • Rak: {row.lokasi}</span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* SATUAN — sengaja bukan <input>, supaya panah kiri/kanan tetap
                          ditangani navigasi grid. Enter / klik membuka pemilih satuan. */}
                      <td
                        className={`border-r border-gray-200 px-2 py-0.5 text-xs whitespace-nowrap ${row.barangId ? 'cursor-pointer' : ''} ${isActiveRow && activeCol === SATUAN_COL ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}
                        title={row.barangId ? 'Enter / klik untuk ganti satuan' : undefined}
                        onClick={e => { e.stopPropagation(); if (row.barangId) openSatuanPicker(idx); }}
                      >
                        {row.satuan}
                        {row.isi > 1 && <span className="text-gray-400"> ({row.isi})</span>}
                      </td>

                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 3 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.qty}
                          bufferStr={isActiveRow && activeCol === 3 && numberBuffer?.row === idx && numberBuffer?.col === 3 ? numberBuffer.str : undefined}
                          onChange={v => {
                            const discRp = Math.round(v * row.harga * (row.discPct / 100));
                            updateItem(idx, { qty: v, discRp });
                          }}
                          onNavigate={(dir) => {
                            // Dispatch arrow key so global handler navigates
                            setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0);
                          }}
                        />
                      </td>

                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 4 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.harga}
                          bufferStr={isActiveRow && activeCol === 4 && numberBuffer?.row === idx && numberBuffer?.col === 4 ? numberBuffer.str : undefined}
                          onChange={v => {
                            const discRp = Math.round(row.qty * v * (row.discPct / 100));
                            updateItem(idx, { harga: v, discRp });
                          }}
                          onNavigate={(dir) => {
                            setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0);
                          }}
                        />
                      </td>

                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 5 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.discPct}
                          bufferStr={isActiveRow && activeCol === 5 && numberBuffer?.row === idx && numberBuffer?.col === 5 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { discPct: v })}
                          onNavigate={(dir) => {
                            setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0);
                          }}
                        />
                      </td>

                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 6 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.discRp}
                          bufferStr={isActiveRow && activeCol === 6 && numberBuffer?.row === idx && numberBuffer?.col === 6 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { discRp: v })}
                          onNavigate={(dir) => {
                            setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0);
                          }}
                        />
                      </td>

                      <td className="border-r border-gray-200 px-1 text-right font-semibold text-green-900 text-xs">
                        {row.subtotal === 0 ? '' : fmt(row.subtotal)}
                      </td>

                      <td className="px-1 text-center">
                        {row.barangId && (
                          <button onClick={e => {
                            e.stopPropagation();
                            const next = ensureEmptyLastRow(items.filter((_, i) => i !== idx));
                            setItems(next);
                            setActiveRow(Math.min(activeRow, next.length - 1));
                          }} aria-label="Hapus baris" className="text-red-400 hover:text-red-600 text-xs">✕</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Bottom section */}
          <div className="bg-green-100 border-t border-green-300 px-4 py-2 shrink-0 flex items-end justify-between">
            <div className="flex flex-col gap-0.5">
              <label className="flex items-center gap-1 text-xs cursor-pointer">
                <input type="checkbox" checked={cetakNota} onChange={e => setCetakNota(e.target.checked)} />
                Cetak Nota
              </label>
              <div className="flex items-center gap-2 mt-1 text-xs text-gray-500 flex-wrap max-w-md">
                <span>↑↓←→ Navigasi</span>
                <span>|</span>
                <span>Enter: Pilih Barang / Edit</span>
                <span>|</span>
                <span>F8: SIMPAN</span>
                <span>|</span>
                <span>F10: Pelanggan</span>
                <span>|</span>
                <span>ESC: Batal</span>
              </div>
              <input value={keterangan} onChange={e => setKeterangan(e.target.value)}
                placeholder="Keterangan..."
                className="border bg-white px-1 py-0.5 text-xs w-48 mt-1" />
            </div>

            <div className="flex flex-col gap-1 min-w-75">
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-24 text-right">SUBTOTAL</span>
                <input readOnly value={fmt(subtotal)} className="border bg-gray-100 text-right text-xs px-1 py-0.5 w-36 rounded" />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-24 text-right">DISC. (%)</span>
                <input type="number" value={disc} min={0} max={100}
                  onChange={e => setDisc(parseFloat(e.target.value) || 0)}
                  className="border bg-white text-right text-xs px-1 py-0.5 w-14 rounded" />
                <input readOnly value={fmt(discAmount)} className="border bg-gray-100 text-right text-xs px-1 py-0.5 w-20 rounded" />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-24 text-right">PPN (%)</span>
                <input type="number" value={ppn} min={0}
                  onChange={e => setPpn(parseFloat(e.target.value) || 0)}
                  className="border bg-white text-right text-xs px-1 py-0.5 w-14 rounded" />
                <input readOnly value={fmt(ppnAmount)} className="border bg-gray-100 text-right text-xs px-1 py-0.5 w-20 rounded" />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-24 text-right font-bold">GRANDTOTAL</span>
                <input readOnly value={fmt(grandTotal)} className="border bg-green-900 text-white text-right text-xs px-1 py-0.5 w-36 font-bold rounded" />
              </div>
              {pelangganId && (
                <>
                  <div className="flex items-center gap-2 justify-end">
                    <span className="text-xs text-right font-bold">PIUTANG BLM BAYAR</span>
                    <input readOnly value={fmt(piutangBelumBayar)} className="border bg-green-700 text-white text-right text-xs px-1 py-0.5 w-36 font-bold rounded" />
                  </div>
                  <div className="flex items-center gap-2 justify-end">
                    <span className="text-xs text-right font-bold">TOTAL SEMUA</span>
                    <input readOnly value={fmt(grandTotal)} className="border bg-green-700 text-white text-right text-xs px-1 py-0.5 w-36 font-bold rounded" />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div className="bg-green-200 border-t border-green-400 px-3 py-1.5 flex items-center gap-2 shrink-0">
            <button onClick={handleSave} disabled={saving}
              className="px-6 py-1.5 bg-green-700 hover:bg-green-800 text-white text-xs font-bold rounded">
              {saving ? 'Menyimpan...' : 'SIMPAN (F8)'}
            </button>
            <button onClick={() => { setShowForm(false); setEditId(null); }}
              className="px-6 py-1.5 bg-gray-500 hover:bg-gray-600 text-white text-xs font-bold rounded">
              BATAL (ESC)
            </button>
          </div>
        </div>
      )}

      {/* ── PICKERS ──────────────────────────────────────────────────────── */}
      {showPelangganPicker && <PelangganPicker onSelect={handleSelectPelanggan} onClose={() => setShowPelangganPicker(false)} />}
      {showKasPicker && <KasPicker onSelect={handleSelectKas} onClose={() => setShowKasPicker(false)} />}
      {showKaryawanPicker && <KaryawanPicker onSelect={handleSelectKaryawan} onClose={() => setShowKaryawanPicker(false)} />}
      {showBarangPicker && <BarangPicker jenis={jenis} initialQ={barangPickerQ} onSelect={handleSelectBarang} onClose={() => setShowBarangPicker(false)} onAddBarang={() => setShowAddBarangModal(true)} refreshKey={barangRefreshKey} />}
      {showCabangPicker && <CabangPicker onSelect={handleSelectCabang} onClose={() => setShowCabangPicker(false)} />}
      {satuanPicker && (
        <SatuanPicker
          namaBarang={satuanPicker.barang.nama}
          satuanList={getSatuanList(satuanPicker.barang)}
          current={items[satuanPicker.row]?.satuan}
          hargaLabel="HARGA / SAT"
          hargaSatuan={s => items[satuanPicker.row]
            ? hargaGantiSatuan(items[satuanPicker.row], satuanPicker.barang, s)
            : hargaMaster(satuanPicker.barang, s, jenis)}
          onSelect={handleSelectSatuan}
          onClose={() => setSatuanPicker(null)}
        />
      )}
      {showAddBarangModal && (
        <BarangModal
          initialData={EMPTY_FORM}
          onClose={() => setShowAddBarangModal(false)}
          onSave={handleSaveBarang}
          saving={savingBarang}
        />
      )}

      {/* ── POPUP PEMBAYARAN (Simpan / F8) ───────────────────────────────── */}
      {showBayar && (
        <PembayaranModal
          jenisLabel="PENJUALAN"
          total={grandTotal}
          isCash={terimaUang}
          piutangAtasNama={pelangganId ? pelangganNama : undefined}
          pembayaranLabel={pembayaran === 'Custom' ? `Tempo ${tempoHari} hari` : `Tempo ${pembayaran}`}
          initialBayar={bayarAwal}
          defaultCetak={cetakNota}
          saving={saving}
          error={bayarError}
          onConfirm={simpanTransaksi}
          onClose={() => setShowBayar(false)}
        />
      )}

      {/* ── STRUK (80mm) ─────────────────────────────────────────────────── */}
      {receipt && (
        <ReceiptViewer
          data={receipt.data}
          loading={receipt.loading}
          error={receipt.error}
          title={receipt.data?.invoiceNo ? `Struk ${receipt.data.invoiceNo}` : 'Struk'}
          onClose={closeReceipt}
        />
      )}
    </>
  );
}

export default function JualBase({ jenis }: JualBaseProps) {
  return (
    <Suspense fallback={null}>
      <JualBaseContent jenis={jenis} />
    </Suspense>
  );
}
