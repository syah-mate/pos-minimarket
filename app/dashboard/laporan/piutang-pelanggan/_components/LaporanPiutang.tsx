'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import type jsPDF from 'jspdf';
import { namaTampil, type BarisPiutang } from './shared';

const SEMUA = '__semua__';

function todayStr() {
  const d = new Date();
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ─── Filter pelanggan (bisa diketik) ──────────────────────────────────────────

interface PilihPelangganProps {
  opsi: BarisPiutang[];
  /** Id yang dipilih; kosong = semua. */
  value: string[];
  onChange: (ids: string[]) => void;
  /** Boleh memilih lebih dari satu; pilihan tampil sebagai label di dalam kolom. */
  multi?: boolean;
  disabled?: boolean;
}

function PilihPelanggan({ opsi, value, onChange, multi, disabled }: PilihPelangganProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [buka, setBuka] = useState(false);
  // null = tidak sedang mengetik; mode tunggal menampilkan pilihan yang aktif.
  const [ketik, setKetik] = useState<string | null>(null);
  const [sorot, setSorot] = useState(0);

  const opsiPembeli = opsi.map((p) => ({
    id: p._id,
    label: `${p.kode} — ${namaTampil(p)}`,
    nama: namaTampil(p),
    adaPiutang: p.totSisa > 0,
  }));
  const terpilih = opsiPembeli.filter((o) => value.includes(o.id));
  // Mode multi: yang sudah dipilih pindah ke dalam kolom, jadi hilang dari daftar.
  const daftar = multi
    ? opsiPembeli.filter((o) => !value.includes(o.id))
    : [{ id: SEMUA, label: 'Semua Pelanggan & Cabang', nama: '', adaPiutang: true }, ...opsiPembeli];
  const kata = (ketik ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const hasil = kata.length
    ? daftar.filter((o) => o.id !== SEMUA && kata.every((k) => o.label.toLowerCase().includes(k)))
    : daftar;
  const labelTunggal = multi ? '' : terpilih[0]?.label ?? '';

  const bukaDaftar = () => {
    if (buka || disabled) return;
    setSorot(multi ? 0 : Math.max(0, daftar.findIndex((o) => value.includes(o.id))));
    setBuka(true);
  };
  const tutup = () => {
    setBuka(false);
    setKetik(null);
  };
  const hapus = (id: string) => onChange(value.filter((v) => v !== id));
  const pilih = (id: string) => {
    if (!multi) {
      onChange(id === SEMUA ? [] : [id]);
      tutup();
      return;
    }
    onChange([...value, id]);
    // Daftar tetap terbuka & ketikan dikosongkan supaya bisa langsung mencari berikutnya;
    // sorotan pindah ke pelanggan sesudah yang baru dipilih.
    setKetik(null);
    setSorot(Math.max(0, Math.min(daftar.findIndex((o) => o.id === id), daftar.length - 2)));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!buka) return bukaDaftar();
      const arah = e.key === 'ArrowDown' ? 1 : -1;
      setSorot((i) => Math.max(0, Math.min(hasil.length - 1, i + arah)));
    } else if (e.key === 'Enter' && buka) {
      e.preventDefault();
      if (hasil[sorot]) pilih(hasil[sorot].id);
    } else if (e.key === 'Escape') {
      tutup();
    } else if (e.key === 'Backspace' && multi && !ketik && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="relative">
      <div
        // Klik di mana pun dalam kolom tidak melepas fokus dari input.
        onMouseDown={(e) => {
          if (e.target !== inputRef.current) e.preventDefault();
        }}
        onClick={() => {
          inputRef.current?.focus();
          bukaDaftar();
        }}
        className={`flex items-stretch border border-gray-300 rounded text-sm cursor-text focus-within:ring-2 focus-within:ring-blue-400 ${
          disabled ? 'bg-gray-50 opacity-60' : 'bg-white'
        }`}
      >
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1 px-2 py-1.5 max-h-40 overflow-y-auto">
          {multi &&
            terpilih.map((o) => (
              <span key={o.id} title={o.label} className="inline-flex items-center max-w-full bg-gray-200 text-gray-700 rounded-sm">
                <span className="truncate pl-2 pr-1 py-0.5">{o.nama}</span>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    hapus(o.id);
                  }}
                  aria-label={`Hapus ${o.nama}`}
                  className="self-stretch px-1.5 font-bold rounded-r-sm hover:bg-red-100 hover:text-red-600"
                >
                  ×
                </button>
              </span>
            ))}
          <input
            ref={inputRef}
            id="filter-pelanggan"
            type="text"
            role="combobox"
            aria-expanded={buka}
            aria-controls="daftar-pelanggan"
            aria-autocomplete="list"
            aria-activedescendant={buka && hasil[sorot] ? `opsi-pelanggan-${hasil[sorot].id}` : undefined}
            autoComplete="off"
            disabled={disabled}
            value={ketik ?? labelTunggal}
            placeholder={multi && value.length ? '' : buka ? 'Ketik nama atau kode...' : 'Semua Pelanggan & Cabang'}
            onFocus={(e) => {
              e.target.select();
              bukaDaftar();
            }}
            onBlur={tutup}
            onChange={(e) => {
              setKetik(e.target.value);
              setSorot(0);
              setBuka(true);
              // Mode tunggal: input dikosongkan = kembali ke semua pelanggan.
              if (!multi && !e.target.value) onChange([]);
            }}
            onKeyDown={handleKeyDown}
            className={`flex-1 min-w-16 px-1 py-0.5 bg-transparent outline-none ${buka ? '' : 'placeholder:text-gray-800'}`}
          />
        </div>

        {value.length > 0 && (
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              onChange([]);
              setKetik(null);
              setSorot(0);
            }}
            aria-label="Hapus semua pilihan"
            title="Hapus semua pilihan"
            className="px-2 text-lg leading-none text-gray-400 hover:text-gray-700"
          >
            ×
          </button>
        )}
        <span className="w-px bg-gray-300 my-2" />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={(e) => {
            if (!buka) return; // dibuka oleh onClick kolom
            e.stopPropagation();
            tutup();
          }}
          aria-label={buka ? 'Tutup daftar' : 'Buka daftar'}
          className="px-2 text-gray-400 hover:text-gray-700"
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 7.5l5 5 5-5" />
          </svg>
        </button>
      </div>

      {buka && (
        <ul
          id="daftar-pelanggan"
          role="listbox"
          aria-multiselectable={multi}
          // Cegah input kehilangan fokus saat daftar diklik atau digulir.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto bg-white border border-gray-200 rounded shadow-lg text-sm py-1"
        >
          {hasil.map((o, i) => {
            const aktif = o.id === SEMUA ? value.length === 0 : value.includes(o.id);
            return (
              <li
                key={o.id}
                id={`opsi-pelanggan-${o.id}`}
                role="option"
                aria-selected={aktif}
                ref={i === sorot ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                onClick={() => pilih(o.id)}
                className={`px-3 py-2 cursor-pointer hover:bg-blue-50 ${i === sorot ? 'bg-blue-100' : ''} ${
                  aktif ? 'font-medium text-blue-700' : 'text-gray-700'
                }`}
              >
                {o.label}
                {!o.adaPiutang && <span className="block text-[11px] font-normal text-gray-400">Tidak ada piutang</span>}
              </li>
            );
          })}
          {hasil.length === 0 && <li className="px-3 py-2 text-gray-400">Pelanggan tidak ditemukan</li>}
        </ul>
      )}
    </div>
  );
}

// ─── Halaman laporan: filter di kiri, PDF di kanan ────────────────────────────

interface LaporanPiutangProps {
  judul: string;
  /** Isi pilihan filter. Harus fungsi yang stabil (di luar komponen). */
  muatOpsi: () => Promise<BarisPiutang[]>;
  /** Ambil data terkini & susun PDF; null = tidak ada data. pelangganIds kosong = semua. */
  buatPdf: (tglCetak: string, pelangganIds: string[]) => Promise<jsPDF | null>;
  /** Filter boleh memilih lebih dari satu pelanggan. */
  multiPelanggan?: boolean;
}

export default function LaporanPiutang({ judul, muatOpsi, buatPdf, multiPelanggan }: LaporanPiutangProps) {
  const [pelangganIds, setPelangganIds] = useState<string[]>([]);
  const [tglCetak, setTglCetak] = useState(todayStr());

  // Pilihan filter: semua pelanggan & cabang, termasuk yang tidak punya piutang.
  const [opsiPelanggan, setOpsiPelanggan] = useState<BarisPiutang[]>([]);
  const [memuatOpsi, setMemuatOpsi] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [empty, setEmpty] = useState(false);
  const [pdfUrl, setPdfUrl] = useState('');

  useEffect(() => {
    let batal = false;
    muatOpsi()
      .then((data) => { if (!batal) setOpsiPelanggan(data); })
      .catch((err: unknown) => { if (!batal) setError(err instanceof Error ? err.message : 'Gagal memuat pelanggan'); })
      .finally(() => { if (!batal) setMemuatOpsi(false); });
    return () => { batal = true; };
  }, [muatOpsi]);

  /** Ganti PDF sambil melepas object URL lama supaya blob tidak menumpuk. */
  const replacePdfUrl = useCallback((next: string) => {
    setPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return next;
    });
  }, []);

  const handleTampilkan = useCallback(async () => {
    setLoading(true);
    setError('');
    setEmpty(false);
    try {
      const pdf = await buatPdf(tglCetak, pelangganIds);
      if (!pdf) {
        replacePdfUrl('');
        setEmpty(true);
        return;
      }
      replacePdfUrl(URL.createObjectURL(pdf.output('blob')));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan');
    } finally {
      setLoading(false);
    }
  }, [pelangganIds, tglCetak, buatPdf, replacePdfUrl]);

  const inputCls =
    'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none';

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start lg:items-stretch overflow-y-auto lg:overflow-hidden">
      {/* ── Kiri: Filter ── */}
      <div className="bg-white rounded-xl shadow p-5 self-start">
        <h2 className="text-base font-bold text-gray-800 mb-4">{judul}</h2>

        <div className="space-y-3">
          <div>
            <label htmlFor="filter-pelanggan" className="block text-xs font-medium text-gray-600 mb-1">Pelanggan / Cabang</label>
            <PilihPelanggan
              opsi={opsiPelanggan}
              value={pelangganIds}
              onChange={setPelangganIds}
              multi={multiPelanggan}
              disabled={memuatOpsi}
            />
            <p className="mt-1 text-[11px] text-gray-400">Laporan hanya memuat yang masih punya piutang. Cabang bertanda [CAB].</p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Tanggal Cetak</label>
            <input type="date" value={tglCetak} onChange={(e) => setTglCetak(e.target.value)} className={inputCls} />
          </div>
        </div>

        <button
          onClick={handleTampilkan}
          disabled={loading || memuatOpsi}
          className="mt-4 w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white px-6 py-2 rounded text-sm font-medium transition"
        >
          {loading || memuatOpsi ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              {memuatOpsi ? 'Memuat data...' : 'Memuat...'}
            </span>
          ) : (
            'Tampilkan'
          )}
        </button>

        {error && (
          <p className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">{error}</p>
        )}
      </div>

      {/* ── Kanan: PDF Viewer ── */}
      <div className="bg-white rounded-xl shadow overflow-hidden min-w-0 h-full min-h-160">
        {pdfUrl ? (
          // Toolbar bawaan PDF viewer browser sudah menyediakan zoom, download & print.
          <iframe key={pdfUrl} src={pdfUrl} className="w-full h-full border-0 block" title={judul} />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center text-gray-400 px-6">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="w-14 h-14 mb-3 text-gray-300">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m5.231 13.481L15 17.25m-4.5-15H5.625c-.621 0-1.125.504-1.125 1.125v16.5c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
            </svg>
            {empty && !loading ? (
              <p className="text-sm text-gray-500">Tidak ada piutang untuk filter yang dipilih.</p>
            ) : (
              <p className="text-sm">Atur filter di sebelah kiri, lalu klik <strong>Tampilkan</strong>.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
