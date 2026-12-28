'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import BarangModal, { BarangInput, EMPTY_FORM, barangToForm } from '@/components/BarangModal';
import { pickList } from '@/lib/apiList';
import { useDebouncedFetch } from '@/app/hooks/useDebouncedFetch';
import { useInfiniteSearch } from '@/app/hooks/useInfiniteSearch';
import InfiniteScroll from '@/components/InfiniteScroll';
import SatuanPicker from '@/components/SatuanPicker';
import { getSatuanList, type SatuanItem } from '@/lib/satuan';
import ReceiptPdfViewer from '@/components/ReceiptPdfViewer';
import PembayaranModal from '@/components/PembayaranModal';
import type { ReceiptData } from '@/types/receipt';
import { buatIdemKey } from '@/lib/idemKey';

// ─── Types ─────────────────────────────────────────────────────────────────────

interface BarangOption {
  _id: string;
  kode: string;
  nama: string;
  satuanBeli: string;
  satuanJual: string;
  isi: number;
  satuanList?: SatuanItem[];
  hargaBeli: number;
  hargaJual: number;
  hargaJualToko: number;
  hargaJualPartai: number;
  hargaJualCabang: number;
  stok: number;
  hasExpired: boolean;
}

interface SupplierOption {
  _id: string;
  kode: string;
  nama: string;
  alamat: string;
  kota: string;
  telp: string;
}

interface KasOption {
  _id: string;
  kode: string;
  nama: string;
  saldo: number;
}

interface ItemRow {
  _key: string;
  barangId: string;
  namaBarang: string;
  satuan: string;
  satuanType: 'jual' | 'beli';
  isi: number;
  qty: number;
  hrgBeli: number;
  hgaToko: number;
  pctToko: number;
  hrgPartai: number;
  pctPartai: number;
  hrgCabang: number;
  pctCabang: number;
  disc: number;
  rupiah: number;
  expired: string;
  hasExpired: boolean;
}

type PembayaranBeliType = 'Cash' | '1 Minggu' | '2 Minggu' | '3 Minggu' | '4 Minggu' | 'Custom';

interface TransaksiDoc {
  _id: string;
  refNo: string;
  tanggal: string;
  supplierNama: string;
  supplierAlamat: string;
  kasKode: string;
  keterangan: string;
  lunas: number;
  hutang: number;
  tempo: string | null;
  lunasOperator: string;
  grandTotal: number;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

// Referensi stabil — dipakai sebagai dependency useDebouncedFetch.
const buildSupplierUrl = (q: string) => `/api/supplier?q=${encodeURIComponent(q)}&limit=100`;
const pickSupplier = (json: unknown) => pickList<SupplierOption>(json);

// Picker barang dimuat per halaman (infinite scroll). `fields=picker` memangkas
// ~10 field yang tidak dipakai, `count=0` membuang countDocuments yang memindai
// seluruh koleksi di setiap ketikan.
const BARANG_PAGE_SIZE = 25;
const buildBarangUrl = (q: string, page: number, deep: boolean) =>
  `/api/barang?q=${encodeURIComponent(q)}&page=${page}&limit=${BARANG_PAGE_SIZE}` +
  `&fields=picker&count=0${deep ? '&deep=1' : ''}`;

const buildTransaksiUrl = (q: string, page: number) =>
  `/api/transaksi-beli?q=${encodeURIComponent(q)}&page=${page}&limit=100&allDates=1`;

const fmt = (n: number) =>
  new Intl.NumberFormat('id-ID').format(Math.round(n));

// ─── Nota pembelian (format sama dengan struk penjualan) ──────────────────────

// Sertakan satuan bila bukan satuan terkecil, supaya "2 x Rp80.000" jelas per DOS.
const receiptItemName = (nama: string, satuan: string, isi: number) =>
  isi > 1 && satuan ? `${nama} (${satuan})` : nama;

const RECEIPT_DATE_FMT: Intl.DateTimeFormatOptions = {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
};

interface ReceiptBeliDoc {
  refNo?: string;
  tanggal?: string;
  createdAt?: string;
  operator?: string;
  supplierNama?: string;
  pembayaran?: string;
  items?: { namaBarang: string; satuan?: string; isi?: number; qty: number; hrgBeli: number; disc?: number; rupiah: number }[];
  subtotal?: number;
  disc?: number;
  ppn?: number;
  grandTotal?: number;
  bayar?: number;
  kembalian?: number;
  hutang?: number;
}

// Bangun data nota dari dokumen pembelian tersimpan (respons simpan atau
// GET /api/transaksi-beli/:id). Tanggal disimpan tanpa jam → jam dari createdAt.
function receiptFromBeliDoc(doc: ReceiptBeliDoc): ReceiptData {
  const items = doc.items || [];
  const sub = Number(doc.subtotal ?? items.reduce((s, it) => s + Number(it.rupiah || 0), 0));
  const discAmt = Math.round(sub * (Number(doc.disc || 0) / 100));
  const afterDisc = sub - discAmt;
  const ppnAmt = Math.round(afterDisc * (Number(doc.ppn || 0) / 100));
  const total = Math.round(Number(doc.grandTotal ?? afterDisc + ppnAmt));

  const when = new Date(doc.tanggal || doc.createdAt || Date.now());
  if (doc.createdAt && when.getHours() === 0 && when.getMinutes() === 0) {
    const c = new Date(doc.createdAt);
    when.setHours(c.getHours(), c.getMinutes());
  }

  const remaining = Math.max(0, Math.round(Number(doc.hutang || 0)));

  return {
    title: 'NOTA PEMBELIAN',
    invoiceNo: doc.refNo,
    date: when.toLocaleString('id-ID', RECEIPT_DATE_FMT),
    cashier: doc.operator || 'admin',
    cashierLabel: 'Operator',
    customer: doc.supplierNama || undefined,
    customerLabel: 'Supplier',
    items: items.map(it => ({
      name: receiptItemName(it.namaBarang, it.satuan || '', it.isi || 1)
        + (it.disc ? ` [Disc ${fmt(it.disc)}]` : ''),
      qty: it.qty, price: it.hrgBeli, total: it.rupiah,
    })),
    subtotal: sub,
    discount: discAmt,
    tax: ppnAmt,
    total,
    // Bayar/Kembali hanya untuk pembelian Cash yang nominal bayarnya tercatat.
    ...((doc.pembayaran || 'Cash') === 'Cash' && Number(doc.bayar) > 0
      ? { paid: Number(doc.bayar), change: Number(doc.kembalian || 0) }
      : {}),
    remaining,
    status: remaining > 0 ? 'Hutang' : 'Lunas',
    footer: doc.pembayaran && doc.pembayaran !== 'Cash' ? `Pembayaran: Tempo ${doc.pembayaran}` : 'Pembayaran: Cash',
  };
}

function toDateInput(d: Date | string) {
  const dt = typeof d === 'string' ? new Date(d) : d;
  if (isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
}

function todayStr() {
  return toDateInput(new Date());
}

function emptyRow(): ItemRow {
  return {
    _key: Math.random().toString(36).slice(2),
    barangId: '', namaBarang: '', satuan: '',
    satuanType: 'jual', isi: 1, qty: 0, hrgBeli: 0,
    hgaToko: 0, pctToko: 0, hrgPartai: 0, pctPartai: 0,
    hrgCabang: 0, pctCabang: 0, disc: 0, rupiah: 0,
    expired: '', hasExpired: false,
  };
}

function computeRupiah(row: ItemRow) {
  return Math.max(0, row.qty * row.hrgBeli - row.disc);
}

/**
 * Satuan yang dipilih sistem saat barang ditambahkan ke form: satuan terkecil
 * (isi 1). Harga satuan lain diturunkan sebagai `hargaBeli * isi`, jadi harga
 * per pcs-nya (lihat `hrgBeliPerPcs`) sama untuk semua satuan.
 *
 * `satuanType` tetap disimpan demi kompatibilitas API & laporan:
 * 'jual' = isi 1, 'beli' = isi > 1 (stok bertambah `qty * isi`).
 */
function defaultSatuan(b: BarangOption): SatuanItem {
  return getSatuanList(b)[0];
}

function satuanTypeOf(isi: number): 'jual' | 'beli' {
  return isi > 1 ? 'beli' : 'jual';
}

function hrgBeliPerPcs(row: ItemRow) {
  if (row.satuanType === 'beli' && row.isi > 1) return row.hrgBeli / row.isi;
  return row.hrgBeli;
}

function pctFrom(jual: number, beli: number) {
  if (beli === 0) return 0;
  return Math.round(((jual / beli) - 1) * 10000) / 100;
}

// ─── Supplier Picker ───────────────────────────────────────────────────────────

function SupplierPicker({
  onSelect,
  onClose,
}: {
  onSelect: (s: SupplierOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);
  const { list, loading, search, searchNow, flushPending } =
    useDebouncedFetch<SupplierOption>(buildSupplierUrl, pickSupplier);

  useEffect(() => {
    inputRef.current?.focus();
    searchNow('');
  }, [searchNow]);

  useEffect(() => { setSelectedIndex(0); }, [list]);
  useEffect(() => { selectedRowRef.current?.scrollIntoView({ block: 'nearest' }); }, [selectedIndex]);

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(prev => Math.min(prev + 1, list.length - 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(prev => Math.max(prev - 1, 0)); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (flushPending(q)) return; if (list.length > 0 && list[selectedIndex]) onSelect(list[selectedIndex]); return; }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-175 max-h-[80vh] flex flex-col">
        <div className="bg-blue-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH SUPPLIER</span>
          <button onClick={onClose} className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b flex gap-2">
          <input
            ref={inputRef}
            value={q}
            onChange={e => { setQ(e.target.value); search(e.target.value); }}
            onKeyDown={handleInputKeyDown}
            placeholder="Cari nama / kode / kota..."
            className="border rounded px-2 py-1 text-sm flex-1"
          />
        </div>
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-blue-600 text-white sticky top-0">
              <tr>
                {['KODE','NAMA','ALAMAT','KOTA','TELP'].map(h => (
                  <th key={h} className="px-2 py-1 text-left border border-blue-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={5} className="text-center py-6 text-gray-400">Memuat...</td></tr>
              )}
              {!loading && list.map((s, i) => {
                const isSelected = i === selectedIndex;
                return (
                <tr
                  key={s._id} ref={isSelected ? selectedRowRef : null}
                  className={`cursor-pointer ${isSelected ? 'bg-blue-300 font-semibold' : i % 2 === 0 ? 'bg-white hover:bg-blue-100' : 'bg-blue-50 hover:bg-blue-100'}`}
                  onClick={() => onSelect(s)}
                  onMouseEnter={() => setSelectedIndex(i)}
                >
                  <td className="px-2 py-1 border border-gray-200">{s.kode}</td>
                  <td className="px-2 py-1 border border-gray-200">{s.nama}</td>
                  <td className="px-2 py-1 border border-gray-200">{s.alamat}</td>
                  <td className="px-2 py-1 border border-gray-200">{s.kota}</td>
                  <td className="px-2 py-1 border border-gray-200">{s.telp}</td>
                </tr>
                );
              })}
              {!loading && list.length === 0 && (
                <tr><td colSpan={5} className="text-center py-6 text-gray-400 italic">Tidak ada data</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Kas Picker ────────────────────────────────────────────────────────────────

function KasPicker({
  onSelect,
  onClose,
}: {
  onSelect: (k: KasOption) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<KasOption[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    fetch('/api/kas').then(r => r.json()).then(setList);
  }, []);

  useEffect(() => { setSelectedIndex(0); }, [list]);
  useEffect(() => { selectedRowRef.current?.scrollIntoView({ block: 'nearest' }); }, [selectedIndex]);

  const filtered = list.filter(
    k => k.nama.toLowerCase().includes(q.toLowerCase()) || k.kode.toLowerCase().includes(q.toLowerCase())
  );

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(prev => Math.min(prev + 1, filtered.length - 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(prev => Math.max(prev - 1, 0)); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (filtered.length > 0 && filtered[selectedIndex]) onSelect(filtered[selectedIndex]); return; }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-112.5 max-h-[60vh] flex flex-col">
        <div className="bg-blue-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH KAS</span>
          <button onClick={onClose} className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b">
          <input
            ref={inputRef}
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Cari kode / nama..."
            className="border rounded px-2 py-1 text-sm w-full"
          />
        </div>
        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-blue-600 text-white sticky top-0">
              <tr>
                {['KODE','NAMA','SALDO'].map(h => (
                  <th key={h} className="px-2 py-1 text-left border border-blue-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((k, i) => {
                const isSelected = i === selectedIndex;
                return (
                <tr
                  key={k._id} ref={isSelected ? selectedRowRef : null}
                  className={`cursor-pointer ${isSelected ? 'bg-blue-300 font-semibold' : i % 2 === 0 ? 'bg-white hover:bg-blue-100' : 'bg-blue-50 hover:bg-blue-100'}`}
                  onClick={() => onSelect(k)}
                  onMouseEnter={() => setSelectedIndex(i)}
                >
                  <td className="px-2 py-1 border border-gray-200">{k.kode}</td>
                  <td className="px-2 py-1 border border-gray-200">{k.nama}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{fmt(k.saldo)}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Barang Picker ─────────────────────────────────────────────────────────────

function BarangPicker({
  initialQ = '',
  onSelect,
  onClose,
  onAddBarang,
  refreshKey,
}: {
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

  // Guard `> 0` supaya tidak menembak fetch kedua saat mount (efek di atas sudah
  // memuat halaman pertama).
  useEffect(() => {
    if (refreshKey > 0) searchNow(q);
  }, [refreshKey]);

  // Reset selection hanya pada pencarian baru — bukan saat halaman berikutnya
  // di-append, supaya highlight tidak melompat balik ke baris pertama.
  useEffect(() => { setSelectedIndex(0); }, [generation]);
  useEffect(() => { selectedRowRef.current?.scrollIntoView({ block: 'nearest' }); }, [selectedIndex]);

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setSelectedIndex(prev => {
        // Menavigasi sampai dasar daftar ikut memicu halaman berikutnya.
        if (prev >= list.length - 2) loadMore();
        return Math.min(prev + 1, list.length - 1);
      });
      return;
    }
    if (e.key === 'ArrowUp') { e.preventDefault(); keyboardNavRef.current = true; setSelectedIndex(prev => Math.max(prev - 1, 0)); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (flushPending(q)) return; if (list.length > 0 && list[selectedIndex]) onSelect(list[selectedIndex]); return; }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-white rounded shadow-xl w-200 max-h-[80vh] flex flex-col">
        <div className="bg-blue-700 text-white px-4 py-2 font-bold text-sm flex justify-between">
          <span>PILIH BARANG</span>
          <button onClick={onClose} className="hover:text-red-300">✕</button>
        </div>
        <div className="p-3 border-b flex gap-2">
          <input
            ref={inputRef}
            value={q}
            onChange={e => { setQ(e.target.value); search(e.target.value); }}
            onKeyDown={handleInputKeyDown}
            placeholder="Cari nama / kode / kategori..."
            className="border rounded px-2 py-1 text-sm flex-1"
          />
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
            <thead className="bg-blue-600 text-white sticky top-0">
              <tr>
                {['KODE','NAMA BARANG','SAT JUAL','SAT BELI','ISI','STOK','HRG BELI','HRG JUAL'].map(h => (
                  <th key={h} className="px-2 py-1 text-left border border-blue-500 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={8} className="text-center py-6 text-gray-400">Memuat...</td></tr>
              )}
              {!loading && list.map((b, i) => {
                const isSelected = i === selectedIndex;
                return (
                <tr
                  key={b._id} ref={isSelected ? selectedRowRef : null}
                  className={`cursor-pointer ${isSelected ? 'bg-blue-300 font-semibold' : i % 2 === 0 ? 'bg-white hover:bg-blue-100' : 'bg-blue-50 hover:bg-blue-100'}`}
                  onClick={() => onSelect(b)}
                  onMouseEnter={() => { if (!keyboardNavRef.current) setSelectedIndex(i); }}
                >
                  <td className="px-2 py-1 border border-gray-200">{b.kode}</td>
                  <td className="px-2 py-1 border border-gray-200">{b.nama}</td>
                  <td className="px-2 py-1 border border-gray-200">{b.satuanJual}</td>
                  <td className="px-2 py-1 border border-gray-200">{b.satuanBeli}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{b.isi}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{b.stok}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{fmt(b.hargaBeli)}</td>
                  <td className="px-2 py-1 border border-gray-200 text-right">{fmt(b.hargaJual)}</td>
                </tr>
                );
              })}
              {!loading && list.length === 0 && (
                <tr><td colSpan={8} className="text-center py-6 text-gray-400 italic">Tidak ada data</td></tr>
              )}
            </tbody>
          </table>
        </InfiniteScroll>
      </div>
    </div>
  );
}

// ─── Number Cell (inline editable) ────────────────────────────────────────────

function NumberCell({ value, onChange, onNavigate, bufferStr }: {
  value: number;
  onChange: (v: number) => void;
  onNavigate?: (dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => void;
  bufferStr?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) setTimeout(() => inputRef.current?.focus(), 0);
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
        if (e.key === 'Escape') { setEditing(false); return; }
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

const EDITABLE_COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // namaBarang, satuan, qty, hrgBeli, hgaToko, pctToko, hrgPartai, pctPartai, hrgCabang, pctCabang, disc
const SATUAN_COL = 2;
// Kolom yang menerima ketikan angka langsung (tanpa nama barang & satuan).
const NUMBER_COLS = EDITABLE_COLS.filter(c => c !== 1 && c !== SATUAN_COL);

// ─── Main Component ────────────────────────────────────────────────────────────

export default function BeliPage() {
  // List state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');

  // View state
  const [showForm, setShowForm] = useState(false);

  // Form header state
  const [refNo, setRefNo] = useState('');
  // Identitas form baru: idemKey mencegah simpan ganda; refNo = nomor saran server, untuk
  // mengetahui apakah pengguna menggantinya.
  const formBaruRef = useRef({ idemKey: '', refNo: '' });
  const [tanggal, setTanggal] = useState(todayStr());
  const [supplierId, setSupplierId] = useState('');
  const [supplierNama, setSupplierNama] = useState('');
  const [supplierAlamat, setSupplierAlamat] = useState('');
  const [kasId, setKasId] = useState('');
  const [kasKode, setKasKode] = useState('');
  const [kasNama, setKasNama] = useState('');
  const [kasSaldo, setKasSaldo] = useState(0);
  const [keterangan, setKeterangan] = useState('');
  const [pembayaran, setPembayaran] = useState<PembayaranBeliType>('Cash');
  const [tempoHari, setTempoHari] = useState(0);
  const [disc, setDisc] = useState(0);
  const [ppn, setPpn] = useState(0);
  const [cetakBarcode, setCetakBarcode] = useState(false);
  const [updateHargaJual, setUpdateHargaJual] = useState(true);
  const [cetakNota, setCetakNota] = useState(false);
  const [receipt, setReceipt] = useState<{ data: ReceiptData | null; loading?: boolean; error?: string } | null>(null);
  const closeReceipt = useCallback(() => setReceipt(null), []);

  // Popup pembayaran (muncul saat Simpan / F8). `bayarAwal` = nominal tersimpan
  // saat mengedit transaksi lama.
  const [showBayar, setShowBayar] = useState(false);
  const [bayarAwal, setBayarAwal] = useState(0);
  const [bayarError, setBayarError] = useState('');
  const showBayarRef = useRef(showBayar);
  showBayarRef.current = showBayar;

  // Items state
  const [items, setItems] = useState<ItemRow[]>([emptyRow()]);
  const [activeRow, setActiveRow] = useState(0);
  const [activeCol, setActiveCol] = useState(1); // 1 = nama barang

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
    const hrgPcs = hrgBeliPerPcs(row);

    if (col === 3) { // qty
      updateItem(rowIdx, { qty: val });
    } else if (col === 4) { // hrgBeli
      const pcs = row.satuanType === 'beli' ? val / row.isi : val;
      updateItem(rowIdx, { hrgBeli: val, pctToko: pctFrom(row.hgaToko, pcs), pctPartai: pctFrom(row.hrgPartai, pcs), pctCabang: pctFrom(row.hrgCabang, pcs) });
    } else if (col === 5) { // hgaToko
      updateItem(rowIdx, { hgaToko: val, pctToko: pctFrom(val, hrgPcs) });
    } else if (col === 6) { // pctToko
      updateItem(rowIdx, { pctToko: val, hgaToko: Math.round(hrgPcs * (1 + val / 100)) });
    } else if (col === 7) { // hrgPartai
      updateItem(rowIdx, { hrgPartai: val, pctPartai: pctFrom(val, hrgPcs) });
    } else if (col === 8) { // pctPartai
      updateItem(rowIdx, { pctPartai: val, hrgPartai: Math.round(hrgPcs * (1 + val / 100)) });
    } else if (col === 9) { // hrgCabang
      updateItem(rowIdx, { hrgCabang: val, pctCabang: pctFrom(val, hrgPcs) });
    } else if (col === 10) { // pctCabang
      updateItem(rowIdx, { pctCabang: val, hrgCabang: Math.round(hrgPcs * (1 + val / 100)) });
    } else if (col === 11) { // disc
      updateItem(rowIdx, { disc: val });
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

  // Picker states
  const [showSupplierPicker, setShowSupplierPicker] = useState(false);
  const [showKasPicker, setShowKasPicker] = useState(false);
  const [showBarangPicker, setShowBarangPicker] = useState(false);
  // Query awal picker barang: teks yang diketik di kolom nama barang sebelum Enter.
  const [barangPickerQ, setBarangPickerQ] = useState('');
  // Pemilih satuan untuk baris yang sudah berisi barang.
  const [satuanPicker, setSatuanPicker] = useState<{ row: number; barang: BarangOption } | null>(null);
  const [targetRow, setTargetRow] = useState(0);

  // Add barang modal
  const [showAddBarangModal, setShowAddBarangModal] = useState(false);
  // Modal edit data barang (F2) untuk barang di baris aktif.
  const [editBarang, setEditBarang] = useState<{ id: string; form: BarangInput } | null>(null);
  const [loadingEditBarang, setLoadingEditBarang] = useState(false);
  const [savingBarang, setSavingBarang] = useState(false);
  const [barangRefreshKey, setBarangRefreshKey] = useState(0);

  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [scanInput, setScanInput] = useState('');
  const namaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setScanInput(''); }, [activeRow]);

  useEffect(() => {
    if (showForm && activeCol === 1) {
      setTimeout(() => namaInputRef.current?.focus(), 50);
    } else if (activeCol !== 1) {
      namaInputRef.current?.blur();
    }
  }, [showForm, activeRow, activeCol]);

  // ── Fetch list ─────────────────────────────────────────────────────────────

  const transaksi = useInfiniteSearch<TransaksiDoc>(buildTransaksiUrl);

  // ── Open form ──────────────────────────────────────────────────────────────

  async function openNewForm() {
    const today = todayStr();
    const res = await fetch(`/api/transaksi-beli?action=next-ref&date=${today}`);
    const { refNo: nr } = await res.json();
    formBaruRef.current = { idemKey: buatIdemKey(), refNo: nr };
    setRefNo(nr);
    setTanggal(today);
    setSupplierId(''); setSupplierNama(''); setSupplierAlamat('');
    setKasId(''); setKasKode(''); setKasNama(''); setKasSaldo(0);
    setKeterangan(''); setPembayaran('Cash'); setTempoHari(0);
    setDisc(0); setPpn(0); setCetakBarcode(false);
    setUpdateHargaJual(true); setCetakNota(false); setBayarAwal(0);
    setItems([emptyRow()]); setActiveRow(0); setActiveCol(1); setNumberBuffer(null);
    setError('');
    setShowForm(true);
  }

  // ── Open edit form ──────────────────────────────────────────────────────────

  async function openEditForm(id: string) {
    const res = await fetch(`/api/transaksi-beli/${id}`);
    const doc = await res.json();
    setEditId(id);
    setRefNo(doc.refNo);
    setTanggal(toDateInput(doc.tanggal));
    setSupplierId(doc.supplierId || '');
    setSupplierNama(doc.supplierNama || '');
    setSupplierAlamat(doc.supplierAlamat || '');
    setKasId(doc.kasId || '');
    setKasKode(doc.kasKode || '');
    setKasNama(doc.kasNama || '');
    setKasSaldo(0);
    setKeterangan(doc.keterangan || '');
    const rawPembayaran = doc.pembayaran || 'Cash';
    setPembayaran(rawPembayaran === 'Tempo' ? 'Custom' : rawPembayaran as PembayaranBeliType);
    setTempoHari(doc.tempoHari || 0);
    setDisc(doc.disc || 0);
    setPpn(doc.ppn || 0);
    setCetakBarcode(doc.cetakBarcode || false);
    setUpdateHargaJual(doc.updateHargaJual || false);
    setCetakNota(false);
    setBayarAwal(Number(doc.bayar) || 0);
    const loadedItems: ItemRow[] = (doc.items || []).map((item: Omit<ItemRow, '_key'>) => ({
      ...item,
      _key: Math.random().toString(36).slice(2),
      expired: item.expired ? toDateInput(item.expired as unknown as string) : '',
      hasExpired: !!item.expired,
    }));
    setItems(ensureEmptyLastRow(loadedItems));
    setActiveRow(0); setActiveCol(1); setNumberBuffer(null);
    setError('');
    setShowForm(true);
  }

  // ── Totals ─────────────────────────────────────────────────────────────────

  const subtotal = items.reduce((s, r) => s + r.rupiah, 0);
  const discAmount = subtotal * (disc / 100);
  const afterDisc = subtotal - discAmount;
  const ppnAmount = afterDisc * (ppn / 100);
  const grandTotal = afterDisc + ppnAmount;

  // ── Item helpers ───────────────────────────────────────────────────────────

  function updateItem(idx: number, patch: Partial<ItemRow>) {
    setItems(prev =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const updated = { ...r, ...patch };
        updated.rupiah = computeRupiah(updated);
        return updated;
      })
    );
  }

  function applyBarangToRow(idx: number, b: BarangOption, sat: SatuanItem) {
    const hrgBeli = b.hargaBeli * sat.isi;
    const satuan = sat.satuan;
    const satuanType = satuanTypeOf(sat.isi);
    const hrgBeliPcs = b.hargaBeli;
    const hgaToko = b.hargaJualToko || b.hargaJual;
    const hrgPartai = b.hargaJualPartai || b.hargaJual;
    const hrgCabang = b.hargaJualCabang || b.hargaJual;
    const pctToko = pctFrom(hgaToko, hrgBeliPcs);
    const pctPartai = pctFrom(hrgPartai, hrgBeliPcs);
    const pctCabang = pctFrom(hrgCabang, hrgBeliPcs);
    setItems(prev =>
      prev.map((r, i) =>
        i === idx
          ? {
              ...r,
              barangId: b._id, namaBarang: b.nama, satuan,
              satuanType, isi: sat.isi, qty: r.qty || 1,
              hrgBeli, hgaToko, pctToko,
              hrgPartai, pctPartai,
              hrgCabang, pctCabang,
              disc: 0, hasExpired: b.hasExpired,
              rupiah: Math.max(0, (r.qty || 1) * hrgBeli),
            }
          : r
      )
    );
  }

  function ensureEmptyLastRow(rows: ItemRow[]) {
    if (rows.length === 0 || rows[rows.length - 1].barangId !== '') {
      return [...rows, emptyRow()];
    }
    return rows;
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

  function addBarangToForm(idx: number, b: BarangOption, sat: SatuanItem) {
    const current = itemsRef.current;
    const existingIdx = current.findIndex(
      r => r.barangId === b._id && r.satuan === sat.satuan
    );
    if (existingIdx !== -1) {
      const existing = current[existingIdx];
      updateItem(existingIdx, { qty: existing.qty + 1 });
      setActiveRow(idx);
      setActiveCol(1);
      setNumberBuffer(null);
      setScanInput('');
      return;
    }
    applyBarangToRow(idx, b, sat);
    setItems(prev => {
      const next = ensureEmptyLastRow(prev);
      setActiveRow(Math.min(idx + 1, next.length - 1));
      return next;
    });
    setActiveCol(1);
    setNumberBuffer(null);
    setScanInput('');
  }

  // ── Picker callbacks ───────────────────────────────────────────────────────

  function handleSelectSupplier(s: SupplierOption) {
    setSupplierId(s._id); setSupplierNama(s.nama); setSupplierAlamat(s.alamat);
    setShowSupplierPicker(false);
  }

  function handleSelectKas(k: KasOption) {
    setKasId(k._id); setKasKode(k.kode); setKasNama(k.nama); setKasSaldo(k.saldo);
    setShowKasPicker(false);
  }

  // Satuan dipilih otomatis: satuan terkecil (isi = 1), jadi scan barang tetap
  // cepat. Satuan bisa diganti lewat kolom SATUAN (panah ke kolom itu lalu
  // Enter, atau klik).
  function handleSelectBarang(b: BarangOption) {
    setShowBarangPicker(false);
    addBarangToForm(targetRow, b, defaultSatuan(b));
  }

  // Exact match from barcode scan
  function handleBarangExactMatch(idx: number, b: BarangOption) {
    setScanInput('');
    addBarangToForm(idx, b, defaultSatuan(b));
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

  // Ganti satuan baris yang sudah ada. Qty, diskon & harga jual (per pcs) yang
  // sudah diubah user dipertahankan; harga beli dikonversi lewat harga per pcs.
  function handleSelectSatuan(sat: SatuanItem) {
    const picker = satuanPicker;
    setSatuanPicker(null);
    if (!picker) return;
    const row = itemsRef.current[picker.row];
    if (!row?.barangId || row.satuan === sat.satuan) return;
    const hrgPcs = hrgBeliPerPcs(row);
    updateItem(picker.row, {
      satuan: sat.satuan,
      isi: sat.isi,
      satuanType: satuanTypeOf(sat.isi),
      hrgBeli: Math.round(hrgPcs * sat.isi),
    });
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

  // ── Edit barang (F2) ────────────────────────────────────────────────────

  async function openEditBarang() {
    const row = itemsRef.current[activeRow];
    if (!row?.barangId) {
      setError('Pilih baris yang berisi barang terlebih dahulu untuk edit data barang.');
      return;
    }
    if (loadingEditBarang) return;
    setLoadingEditBarang(true);
    try {
      const res = await fetch(`/api/barang/${row.barangId}`);
      const doc = await res.json();
      if (!res.ok) throw new Error(doc.message || 'Gagal memuat data barang.');
      setError('');
      setEditBarang({ id: row.barangId, form: barangToForm(doc) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingEditBarang(false);
    }
  }

  async function handleUpdateBarang(data: BarangInput) {
    if (!editBarang) return;
    setSavingBarang(true);
    try {
      const res = await fetch(`/api/barang/${editBarang.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.message || 'Gagal menyimpan data barang');
        return;
      }
      // Nama barang di baris transaksi ikut diperbarui; harga & qty transaksi tidak diubah.
      const id = editBarang.id;
      setItems(prev => prev.map(r => (r.barangId === id ? { ...r, namaBarang: data.nama } : r)));
      setEditBarang(null);
      setBarangRefreshKey(prev => prev + 1);
    } finally {
      setSavingBarang(false);
    }
  }

  const openEditBarangRef = useRef(openEditBarang);
  openEditBarangRef.current = openEditBarang;

  const editBarangOpenRef = useRef(false);
  editBarangOpenRef.current = !!editBarang;

  // ── Save ───────────────────────────────────────────────────────────────────

  // Simpan (tombol / F8): validasi form, lalu buka popup pembayaran. Transaksi
  // baru benar-benar disimpan dari tombol di popup (simpanTransaksi).
  function handleSave() {
    setError('');
    const validItems = items.filter(r => r.barangId && r.qty > 0);
    if (validItems.length === 0) {
      setError('Minimal 1 item barang harus diisi.');
      return;
    }
    if (pembayaran === 'Cash' && !kasId) {
      setError('Pilih kas pembayaran untuk pembelian Cash.');
      return;
    }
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
        : pembayaran === 'Custom' ? tempoHari
        : 0;
      const jatuhTempo = pembayaran !== 'Cash' && resolvedTempoHari > 0
        ? (() => { const d = new Date(tanggal); d.setDate(d.getDate() + resolvedTempoHari); return d.toISOString(); })()
        : null;
      const isEdit = !!editId;
      const body = {
        ...(isEdit ? {} : {
          idemKey: formBaruRef.current.idemKey,
          refNoManual: refNo.trim() !== '' && refNo.trim() !== formBaruRef.current.refNo,
        }),
        refNo, tanggal, supplierId, supplierNama, supplierAlamat,
        kasId, kasKode, kasNama, keterangan, pembayaran,
        tempoHari: resolvedTempoHari,
        tempo: jatuhTempo,
        disc, ppn, subtotal, grandTotal,
        bayar, kembalian,
        items: validItems.map(({ _key, hasExpired, ...r }) => ({
          ...r,
          expired: r.expired ? new Date(r.expired) : null,
        })),
        cetakBarcode, updateHargaJual,
        operator: 'admin',
      };
      const url = isEdit ? `/api/transaksi-beli/${editId}` : '/api/transaksi-beli';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { setBayarError(data.error || 'Gagal menyimpan.'); return; }
      setShowBayar(false);
      setShowForm(false);
      setEditId(null);
      if (isEdit) {
        transaksi.refresh();
      } else {
        setSearchQ('');
        transaksi.searchNow('');
      }
      // Tampilkan kuitansi sebagai PDF 80mm; cetak lewat PDF viewer.
      if (cetak) setReceipt({ data: receiptFromBeliDoc(data) });
    } catch (e) {
      setBayarError((e as Error).message || 'Gagal menyimpan.');
    } finally {
      setSaving(false);
    }
  }

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  const savingRef = useRef(saving);
  savingRef.current = saving;

  // ── Nota (lihat / cetak ulang) ───────────────────────────────────────────

  async function openReceiptDetail(id: string) {
    setReceipt({ data: null, loading: true });
    try {
      const res = await fetch(`/api/transaksi-beli/${id}`);
      const doc = await res.json();
      if (!res.ok) throw new Error(doc.error || 'Gagal memuat transaksi.');
      setReceipt({ data: receiptFromBeliDoc(doc) });
    } catch (e) {
      setReceipt({ data: null, error: (e as Error).message });
    }
  }

  // ── Delete ─────────────────────────────────────────────────────────────────

  async function handleHapus() {
    if (!selectedId) return;
    if (!confirm('Hapus transaksi ini? Stok barang akan dikembalikan.')) return;
    await fetch(`/api/transaksi-beli/${selectedId}`, { method: 'DELETE' });
    setSelectedId(null);
    transaksi.refresh();
  }

  // ── Keyboard navigation ──────────────────────────────────────────────────

  useEffect(() => {
    if (!showForm) return;

    function handleKeyDown(e: KeyboardEvent) {
      // Modal edit barang / popup pembayaran terbuka → biarkan modal yang menangani keyboard.
      if (editBarangOpenRef.current || showBayarRef.current) return;

      // F2 → Edit data barang di baris aktif.
      if (e.key === 'F2') {
        e.preventDefault();
        openEditBarangRef.current();
        return;
      }

      // F8 → Save. Dicek sebelum guard input agar tetap jalan walau fokus
      // sedang berada di input scan barcode / kolom lain.
      if (e.key === 'F8') {
        e.preventDefault();
        if (savingRef.current) return;
        handleSaveRef.current();
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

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
          commitBuffer();
        }
        return;
      }

      if (e.key === 'Backspace') {
        const buf = numberBufferRef.current;
        if (buf && buf.row === activeRow && buf.col === activeCol && buf.str.length > 0) {
          e.preventDefault();
          const newStr = buf.str.slice(0, -1);
          if (newStr === '') {
            setNumberBuffer(null);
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

      if (/^[0-9.]$/.test(e.key) && NUMBER_COLS.includes(activeCol)) {
        e.preventDefault();
        const row = itemsRef.current[activeRow];
        if (!row?.barangId) return;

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

      if (e.key === 'Escape') {
        e.preventDefault();
        setShowForm(false);
        setEditId(null);
        return;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showForm, activeRow, activeCol, items.length]);

  // ─── List columns ──────────────────────────────────────────────────────────

  const listCols = [
    { label: 'TANGGAL', width: '7%' },
    { label: 'NO. FAKTUR', width: '10%' },
    { label: 'SUPPLIER', width: '15%' },
    { label: 'ALAMAT SUPPLIER', width: '17%' },
    { label: 'KODE KAS', width: '7%' },
    { label: 'KETERANGAN', width: '13%' },
    { label: 'LUNAS', width: '8%' },
    { label: 'HUTANG', width: '8%' },
    { label: 'TEMPO', width: '7%' },
    { label: 'LUNAS OPERATOR', width: '8%' },
  ];

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      {/* ── LIST VIEW ─────────────────────────────────────────────────────── */}
      {!showForm && (
        <div className="flex flex-col" style={{ height: 'calc(100vh - 185px)' }}>
          {/* Search bar */}
          <div className="bg-blue-50 border border-blue-200 px-3 py-1.5 flex items-center gap-2 shrink-0">
            <span className="text-xs text-gray-600">Cari:</span>
            <input
              value={searchQ}
              onChange={e => { setSearchQ(e.target.value); transaksi.search(e.target.value); }}
              placeholder="No faktur / supplier / keterangan..."
              className="border rounded px-2 py-0.5 text-xs flex-1 max-w-xs"
            />
          </div>

          {/* Table */}
          <InfiniteScroll source={transaksi} className="flex-1 border border-gray-300">
            {/* Lebar kolom tetap supaya tabel tidak bergeser saat baris baru dimuat. */}
            <table className="w-full table-fixed border-collapse text-xs min-w-[1100px] wrap-break-word">
              <thead className="sticky top-0">
                <tr className="bg-blue-600 text-white">
                  {listCols.map(c => (
                    <th key={c.label} style={{ width: c.width }} className="px-2 py-1.5 text-left border border-blue-500 font-semibold">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {transaksi.loading && transaksi.list.length === 0 && (
                  <tr><td colSpan={10} className="text-center py-10 text-gray-400">Memuat...</td></tr>
                )}
                {transaksi.list.map((t, i) => (
                  <tr
                    key={t._id}
                    onClick={() => setSelectedId(t._id === selectedId ? null : t._id)}
                    onDoubleClick={() => openEditForm(t._id)}
                    className={`cursor-pointer border-b border-gray-100 hover:bg-blue-50 ${
                      selectedId === t._id ? 'bg-blue-200' : i % 2 === 0 ? 'bg-white' : 'bg-blue-50/40'
                    }`}
                  >
                    <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">
                      {t.tanggal ? new Date(t.tanggal).toLocaleDateString('id-ID') : ''}
                    </td>
                    <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">{t.refNo}</td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.supplierNama}</td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.supplierAlamat}</td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.kasKode}</td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.keterangan}</td>
                    <td className="px-2 py-1 border-r border-gray-200 text-right">{fmt(t.lunas)}</td>
                    <td className="px-2 py-1 border-r border-gray-200 text-right">{fmt(t.hutang)}</td>
                    <td className="px-2 py-1 border-r border-gray-200 whitespace-nowrap">
                      {t.tempo ? new Date(t.tempo).toLocaleDateString('id-ID') : ''}
                    </td>
                    <td className="px-2 py-1 border-r border-gray-200">{t.lunasOperator}</td>
                  </tr>
                ))}
                {!transaksi.loading && transaksi.list.length === 0 && (
                  <tr>
                    <td colSpan={10} className="text-center py-16 text-gray-400 italic">
                      Belum ada data transaksi pembelian.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </InfiniteScroll>

          {/* Bottom button bar */}
          <div className="bg-blue-100 border-t border-blue-300 px-3 py-1.5 flex items-center shrink-0">
            <div className="flex gap-1">
              <button
                onClick={openNewForm}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400"
              >
                Tambah
              </button>
              <button
                onClick={() => selectedId && openEditForm(selectedId)}
                disabled={!selectedId}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40"
              >
                Edit
              </button>
              <button
                onClick={handleHapus}
                disabled={!selectedId}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40"
              >
                Hapus
              </button>
              <button
                onClick={() => selectedId && openReceiptDetail(selectedId)}
                disabled={!selectedId}
                className="px-4 py-1 rounded-full bg-gray-200 hover:bg-gray-300 text-xs font-semibold border border-gray-400 disabled:opacity-40"
              >
                Cetak Nota
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ── FORM MODAL ────────────────────────────────────────────────────── */}
      {showForm && (
        <div className="fixed inset-0 z-40 bg-blue-100 flex flex-col" style={{ top: 120 }}>
          {/* Title bar */}
          <div className="bg-blue-800 text-white flex items-center justify-between px-3 py-1 shrink-0">
            <span className="font-bold text-sm tracking-wide">
              {editId ? 'EDIT PEMBELIAN BARANG' : 'PEMBELIAN BARANG'}
            </span>
            <div className="flex gap-1">
              <button className="w-4 h-4 bg-yellow-400 rounded-sm text-[10px] flex items-center justify-center text-black">_</button>
              <button className="w-4 h-4 bg-blue-400 rounded-sm text-[10px] flex items-center justify-center text-white">□</button>
              <button
                onClick={() => { setShowForm(false); setEditId(null); }}
                className="w-4 h-4 bg-red-500 rounded-sm text-[10px] flex items-center justify-center text-white hover:bg-red-700"
              >✕</button>
            </div>
          </div>

          {/* Header form */}
          <div className="bg-blue-200 border-b border-blue-400 px-4 py-2 shrink-0 flex gap-8">
            {/* Left fields */}
            <div className="flex flex-col gap-1 min-w-105">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold w-24 shrink-0">REF NO</span>
                <span className="text-xs">:</span>
                <input
                  value={refNo}
                  onChange={e => setRefNo(e.target.value)}
                  className="border bg-white px-1 py-0.5 text-xs w-36"
                />
                <input
                  type="date"
                  value={tanggal}
                  onChange={e => setTanggal(e.target.value)}
                  className="border bg-white px-1 py-0.5 text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold w-24 shrink-0">SUPPLIER</span>
                <span className="text-xs">:</span>
                <input
                  value={supplierNama}
                  readOnly
                  placeholder="Klik atau tekan Enter..."
                  onKeyDown={e => { if (e.key === 'Enter') setShowSupplierPicker(true); }}
                  onClick={() => setShowSupplierPicker(true)}
                  className="border bg-white px-1 py-0.5 text-xs w-64 cursor-pointer"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold w-24 shrink-0">KODE KAS</span>
                <span className="text-xs">:</span>
                <input
                  value={kasKode}
                  readOnly
                  placeholder="Klik atau tekan Enter..."
                  onKeyDown={e => { if (e.key === 'Enter') setShowKasPicker(true); }}
                  onClick={() => setShowKasPicker(true)}
                  className="border bg-white px-1 py-0.5 text-xs w-28 cursor-pointer"
                />
                {kasKode && (
                  <span className="text-xs text-gray-700 ml-1">
                    {kasNama} &nbsp;|&nbsp; SALDO : <strong>{fmt(kasSaldo)}</strong>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold w-24 shrink-0">KET</span>
                <span className="text-xs">:</span>
                <input
                  value={keterangan}
                  onChange={e => setKeterangan(e.target.value)}
                  className="border bg-white px-1 py-0.5 text-xs w-64"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold w-24 shrink-0">Pembayaran</span>
                <span className="text-xs">:</span>
                <select
                  value={pembayaran}
                  onChange={e => setPembayaran(e.target.value as PembayaranBeliType)}
                  className="border bg-white px-1 py-0.5 text-xs"
                >
                  <option value="Cash">Cash</option>
                  <option value="1 Minggu">1 Minggu</option>
                  <option value="2 Minggu">2 Minggu</option>
                  <option value="3 Minggu">3 Minggu</option>
                  <option value="4 Minggu">4 Minggu</option>
                  <option value="Custom">Custom</option>
                </select>
                {pembayaran === 'Custom' && (
                  <>
                    <span className="text-xs ml-2 shrink-0">Hari:</span>
                    <input
                      type="number"
                      min={0}
                      value={tempoHari}
                      onChange={e => setTempoHari(+e.target.value)}
                      className="border bg-white px-1 py-0.5 text-xs w-16"
                    />
                  </>
                )}
              </div>
            </div>

            {/* Grand total center */}
            <div className="flex-1 flex flex-col items-center justify-center">
              <p className="text-xs text-gray-600 font-semibold tracking-widest">GRANDTOTAL</p>
              <p className="text-4xl font-bold text-blue-900 mt-1">{fmt(grandTotal)}</p>
            </div>
          </div>

          {error && (
            <div className="bg-red-100 border-b border-red-400 text-red-700 text-xs px-4 py-1 shrink-0">
              ⚠ {error}
            </div>
          )}

          {/* Items table */}
          <div className="flex-1 overflow-auto bg-blue-50">
            <table className="border-collapse text-xs min-w-max w-full">
              <thead className="sticky top-0 z-10">
                <tr className="bg-blue-600 text-white">
                  <th className="px-2 py-1 border border-blue-500 w-8 text-center">#</th>
                  <th className="px-2 py-1 border border-blue-500 w-48 text-left">NAMA BARANG</th>
                  <th className="px-2 py-1 border border-blue-500 w-20 text-left">SATUAN</th>
                  <th className="px-2 py-1 border border-blue-500 w-16 text-right">QTY</th>
                  <th className="px-2 py-1 border border-blue-500 w-24 text-right">HRG BELI</th>
                  <th className="px-2 py-1 border border-blue-500 w-24 text-right">HGA TOKO</th>
                  <th className="px-2 py-1 border border-blue-500 w-14 text-right">(%)</th>
                  <th className="px-2 py-1 border border-blue-500 w-24 text-right">HRG PARTAI</th>
                  <th className="px-2 py-1 border border-blue-500 w-14 text-right">(%)</th>
                  <th className="px-2 py-1 border border-blue-500 w-24 text-right">HRG CABANG</th>
                  <th className="px-2 py-1 border border-blue-500 w-14 text-right">(%)</th>
                  <th className="px-2 py-1 border border-blue-500 w-20 text-right">DISC</th>
                  <th className="px-2 py-1 border border-blue-500 w-28 text-right">RUPIAH</th>
                  <th className="px-2 py-1 border border-blue-500 w-24 text-left">EXPIRED</th>
                  <th className="px-2 py-1 border border-blue-500 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((row, idx) => {
                  const isActiveRow = idx === activeRow;
                  const isEmpty = !row.barangId;
                  const hrgPcs = hrgBeliPerPcs(row);

                  return (
                    <tr
                      key={row._key}
                      onClick={() => { setActiveRow(idx); setActiveCol(1); }}
                      className={`border-b border-gray-200 ${
                        isActiveRow && isEmpty
                          ? 'bg-yellow-200'
                          : isActiveRow
                          ? 'bg-blue-100'
                          : idx % 2 === 0
                          ? 'bg-white'
                          : 'bg-blue-50/50'
                      }`}
                    >
                      {/* # */}
                      <td className="px-1 py-0.5 border-r border-gray-200 text-center text-gray-400">
                        {isEmpty ? '' : idx + 1}
                      </td>

                      {/* NAMA BARANG */}
                      <td className={`border-r border-gray-200 p-0 ${isActiveRow && activeCol === 1 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <input
                          ref={isActiveRow ? namaInputRef : undefined}
                          value={(isActiveRow && activeCol === 1) ? scanInput : row.namaBarang}
                          readOnly={!isActiveRow}
                          placeholder={isActiveRow ? (isEmpty ? 'Scan barcode / ketik kode...' : row.namaBarang) : ''}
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
                            const res = await fetch('/api/barang?q=' + encodeURIComponent(code) + '&limit=5&fields=picker&count=0');
                            const json = await res.json();
                            const list: BarangOption[] = json.data || [];
                            const exact = list.find((b: BarangOption) => b.kode.toUpperCase() === code.toUpperCase());
                            if (exact) {
                              handleBarangExactMatch(idx, exact);
                            } else {
                              // Tidak ada kode yang persis sama → buka picker
                              // yang langsung terfilter dengan teks ketikan.
                              setTargetRow(idx);
                              setBarangPickerQ(code);
                              setShowBarangPicker(true);
                            }
                          }}
                          onClick={() => { setActiveRow(idx); setActiveCol(1); if (!isActiveRow) { setTargetRow(idx); setBarangPickerQ(''); setShowBarangPicker(true); } }}
                          className={`w-full px-2 py-0.5 bg-transparent text-gray-900 text-xs cursor-pointer outline-none ${isEmpty ? '' : 'placeholder:text-gray-900'}`}
                        />
                      </td>

                      {/* SATUAN — sengaja bukan <input>, supaya panah kiri/kanan tetap
                          ditangani navigasi grid. Enter / klik membuka pemilih satuan. */}
                      <td
                        className={`border-r border-gray-200 px-2 py-0.5 whitespace-nowrap ${row.barangId ? 'cursor-pointer' : ''} ${isActiveRow && activeCol === SATUAN_COL ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}
                        title={row.barangId ? 'Enter / klik untuk ganti satuan' : undefined}
                        onClick={e => { e.stopPropagation(); if (row.barangId) openSatuanPicker(idx); }}
                      >
                        {row.satuan}
                        {row.isi > 1 && <span className="text-gray-400"> ({row.isi})</span>}
                      </td>

                      {/* QTY */}
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 3 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.qty}
                          bufferStr={isActiveRow && activeCol === 3 && numberBuffer?.row === idx && numberBuffer?.col === 3 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { qty: v })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>

                      {/* HRG BELI */}
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 4 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.hrgBeli}
                          bufferStr={isActiveRow && activeCol === 4 && numberBuffer?.row === idx && numberBuffer?.col === 4 ? numberBuffer.str : undefined}
                          onChange={v => {
                            const pcs = row.satuanType === 'beli' ? v / row.isi : v;
                            updateItem(idx, { hrgBeli: v, pctToko: pctFrom(row.hgaToko, pcs), pctPartai: pctFrom(row.hrgPartai, pcs), pctCabang: pctFrom(row.hrgCabang, pcs) });
                          }}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>

                      {/* HGA TOKO + (%) */}
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 5 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.hgaToko}
                          bufferStr={isActiveRow && activeCol === 5 && numberBuffer?.row === idx && numberBuffer?.col === 5 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { hgaToko: v, pctToko: pctFrom(v, hrgPcs) })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 6 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.pctToko}
                          bufferStr={isActiveRow && activeCol === 6 && numberBuffer?.row === idx && numberBuffer?.col === 6 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { pctToko: v, hgaToko: Math.round(hrgPcs * (1 + v / 100)) })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>

                      {/* HRG PARTAI + (%) */}
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 7 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.hrgPartai}
                          bufferStr={isActiveRow && activeCol === 7 && numberBuffer?.row === idx && numberBuffer?.col === 7 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { hrgPartai: v, pctPartai: pctFrom(v, hrgPcs) })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 8 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.pctPartai}
                          bufferStr={isActiveRow && activeCol === 8 && numberBuffer?.row === idx && numberBuffer?.col === 8 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { pctPartai: v, hrgPartai: Math.round(hrgPcs * (1 + v / 100)) })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>

                      {/* HRG CABANG + (%) */}
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 9 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.hrgCabang}
                          bufferStr={isActiveRow && activeCol === 9 && numberBuffer?.row === idx && numberBuffer?.col === 9 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { hrgCabang: v, pctCabang: pctFrom(v, hrgPcs) })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 10 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.pctCabang}
                          bufferStr={isActiveRow && activeCol === 10 && numberBuffer?.row === idx && numberBuffer?.col === 10 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { pctCabang: v, hrgCabang: Math.round(hrgPcs * (1 + v / 100)) })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>

                      {/* DISC */}
                      <td className={`border-r border-gray-200 ${isActiveRow && activeCol === 11 ? 'ring-2 ring-orange-400 bg-yellow-100' : ''}`}>
                        <NumberCell value={row.disc}
                          bufferStr={isActiveRow && activeCol === 11 && numberBuffer?.row === idx && numberBuffer?.col === 11 ? numberBuffer.str : undefined}
                          onChange={v => updateItem(idx, { disc: v })}
                          onNavigate={(dir) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: dir })), 0)}
                        />
                      </td>

                      {/* RUPIAH */}
                      <td className="border-r border-gray-200 px-1 text-right font-semibold text-blue-900">
                        {row.rupiah === 0 ? '' : fmt(row.rupiah)}
                      </td>

                      {/* EXPIRED */}
                      <td className="border-r border-gray-200 px-1">
                        {row.hasExpired && (
                          <input
                            type="date"
                            value={row.expired}
                            onChange={e => updateItem(idx, { expired: e.target.value })}
                            className="bg-transparent text-xs outline-none w-full"
                          />
                        )}
                      </td>

                      {/* Delete */}
                      <td className="px-1 text-center">
                        {row.barangId && (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              const next = items.filter((_, i) => i !== idx);
                              const safe = ensureEmptyLastRow(next);
                              setItems(safe);
                              setActiveRow(Math.min(activeRow, safe.length - 1));
                            }}
                            className="text-red-400 hover:text-red-600 text-xs leading-none"
                          >✕</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Note */}
          <div className="bg-blue-100 border-t border-blue-300 text-center text-xs text-gray-500 py-0.5 shrink-0 flex items-center justify-center gap-3">
            <span>Note : Harga jual (toko, partai, cabang) yang diisikan adalah harga per PCS</span>
            <span>|</span>
            <span>↑↓←→ Navigasi</span>
            <span>|</span>
            <span>Enter: Pilih Barang</span>
            <span>|</span>
            <span>F8: SIMPAN</span>
            <span>|</span>
            <span>ESC: Batal</span>
          </div>

          {/* Bottom section */}
          <div className="bg-blue-200 border-t border-blue-400 px-4 py-2 shrink-0 flex items-end justify-between">
            {/* Left: checkboxes + operator */}
            <div className="flex flex-col gap-0.5">
              <p className="text-xs text-gray-600 mb-1">Operator : admin</p>
              <label className="flex items-center gap-1 text-xs cursor-pointer">
                <input type="checkbox" checked={cetakBarcode} onChange={e => setCetakBarcode(e.target.checked)} />
                Cetak Barcode Setelah Di Simpan
              </label>
              <label className="flex items-center gap-1 text-xs cursor-pointer">
                <input type="checkbox" checked={updateHargaJual} onChange={e => setUpdateHargaJual(e.target.checked)} />
                Update Harga Jual Otomatis
              </label>
              <label className="flex items-center gap-1 text-xs cursor-pointer">
                <input type="checkbox" checked={cetakNota} onChange={e => setCetakNota(e.target.checked)} />
                Cetak Nota
              </label>
            </div>

            {/* Right: totals */}
            <div className="flex flex-col gap-1 min-w-75">
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-28 text-right">Sub Total</span>
                <input readOnly value={fmt(subtotal)} className="border bg-gray-100 text-right text-xs px-1 py-0.5 w-36 rounded" />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-28 text-right">Disc (%)</span>
                <input
                  type="number" value={disc} min={0} max={100}
                  onChange={e => setDisc(parseFloat(e.target.value) || 0)}
                  className="border bg-white text-right text-xs px-1 py-0.5 w-14 rounded"
                />
                <input readOnly value={fmt(discAmount)} className="border bg-gray-100 text-right text-xs px-1 py-0.5 w-20 rounded" />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-28 text-right">PPN (%)</span>
                <input
                  type="number" value={ppn} min={0}
                  onChange={e => setPpn(parseFloat(e.target.value) || 0)}
                  className="border bg-white text-right text-xs px-1 py-0.5 w-14 rounded"
                />
                <input readOnly value={fmt(ppnAmount)} className="border bg-gray-100 text-right text-xs px-1 py-0.5 w-20 rounded" />
              </div>
              <div className="flex items-center gap-2 justify-end">
                <span className="text-xs w-28 text-right font-bold">Grand Total</span>
                <input readOnly value={fmt(grandTotal)} className="border bg-blue-900 text-white text-right text-xs px-1 py-0.5 w-36 font-bold rounded" />
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="bg-blue-300 border-t border-blue-500 px-3 py-1.5 flex items-center gap-2 shrink-0">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-6 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded"
            >
              {saving ? 'Menyimpan...' : 'SIMPAN (F8)'}
            </button>
            <button
              onClick={openEditBarang}
              disabled={loadingEditBarang}
              className="px-6 py-1.5 bg-blue-500 hover:bg-blue-600 text-white text-xs font-bold rounded disabled:opacity-60"
            >
              {loadingEditBarang ? 'MEMUAT...' : 'EDIT DATA BARANG (F2)'}
            </button>
            <button
              onClick={() => { setShowForm(false); setEditId(null); }}
              className="px-6 py-1.5 bg-gray-500 hover:bg-gray-600 text-white text-xs font-bold rounded"
            >
              BATAL (ESC)
            </button>
          </div>
        </div>
      )}

      {/* ── PICKERS ───────────────────────────────────────────────────────── */}
      {showSupplierPicker && (
        <SupplierPicker onSelect={handleSelectSupplier} onClose={() => setShowSupplierPicker(false)} />
      )}
      {showKasPicker && (
        <KasPicker onSelect={handleSelectKas} onClose={() => setShowKasPicker(false)} />
      )}
      {showBarangPicker && (
        <BarangPicker
          initialQ={barangPickerQ}
          onSelect={handleSelectBarang}
          onClose={() => setShowBarangPicker(false)}
          onAddBarang={() => setShowAddBarangModal(true)}
          refreshKey={barangRefreshKey}
        />
      )}
      {satuanPicker && (
        <SatuanPicker
          namaBarang={satuanPicker.barang.nama}
          satuanList={getSatuanList(satuanPicker.barang)}
          current={items[satuanPicker.row]?.satuan}
          hargaLabel="HRG BELI / SAT"
          hargaPerPcs={items[satuanPicker.row] ? hrgBeliPerPcs(items[satuanPicker.row]) : satuanPicker.barang.hargaBeli}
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
      {editBarang && (
        <BarangModal
          key={editBarang.id}
          initialData={editBarang.form}
          onClose={() => setEditBarang(null)}
          onSave={handleUpdateBarang}
          saving={savingBarang}
        />
      )}
      {/* ── POPUP PEMBAYARAN (Simpan / F8) ── */}
      {showBayar && (
        <PembayaranModal
          jenisLabel="PEMBELIAN"
          total={grandTotal}
          isCash={pembayaran === 'Cash'}
          pembayaranLabel={pembayaran === 'Custom' ? `Tempo ${tempoHari} hari` : `Tempo ${pembayaran}`}
          initialBayar={bayarAwal}
          defaultCetak={cetakNota}
          saving={saving}
          error={bayarError}
          onConfirm={simpanTransaksi}
          onClose={() => setShowBayar(false)}
        />
      )}
      {receipt && (
        <ReceiptPdfViewer
          data={receipt.data}
          loading={receipt.loading}
          error={receipt.error}
          title={receipt.data?.invoiceNo ? `Nota Pembelian ${receipt.data.invoiceNo}` : 'Nota Pembelian'}
          onClose={closeReceipt}
        />
      )}
    </>
  );
}
