'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Popup pembayaran yang muncul saat kasir menekan Simpan (F8) di halaman
 * penjualan / pembelian: menampilkan total, menerima nominal bayar (diketik
 * manual), dan menghitung kembalian otomatis.
 *
 * Pembayaran tempo tidak menerima uang saat transaksi, jadi input bayar
 * disembunyikan dan bayar/kembalian dikirim 0.
 *
 * Keyboard: panah = pilih tombol Simpan / Simpan & Cetak / Batal, Enter = tekan
 * tombol terpilih (awalnya mengikuti `defaultCetak`), F8 = tombol utama, F9 =
 * tombol simpan satunya, Esc = batal. Angka selalu mengisi nominal bayar: fokus
 * tetap di input, yang berpindah hanya penanda tombol terpilih.
 * Event keyboard tidak diteruskan ke halaman, supaya F8/Enter di sini tidak
 * memicu shortcut form di belakangnya.
 */

const fmt = (n: number) => new Intl.NumberFormat('id-ID').format(Math.round(n || 0));

/** Pecahan uang yang ditawarkan sebagai tombol cepat (dibulatkan ke atas). */
const PECAHAN = [10_000, 20_000, 50_000, 100_000];

function saranNominal(total: number): number[] {
  const out = new Set<number>();
  for (const p of PECAHAN) {
    const v = Math.ceil(total / p) * p;
    if (v > total) out.add(v);
  }
  return Array.from(out).sort((a, b) => a - b).slice(0, 3);
}

type Tombol = 'simpan' | 'cetak' | 'batal';

/** Penanda tombol yang akan ditekan oleh Enter. */
const TERPILIH = 'ring-2 ring-offset-2 ring-orange-500';

export interface PembayaranModalProps {
  /** Mis. "PENJUALAN" atau "PEMBELIAN" — dipakai di judul dan label total. */
  jenisLabel: string;
  total: number;
  /** false untuk pembayaran tempo: tanpa input bayar. */
  isCash: boolean;
  /** Teks cara bayar untuk tempo, mis. "Tempo 2 Minggu". */
  pembayaranLabel?: string;
  /** Nominal awal (mis. saat mengedit transaksi lama). 0 = kosong. */
  initialBayar?: number;
  /** Tombol mana yang dipicu Enter. */
  defaultCetak?: boolean;
  saving?: boolean;
  error?: string;
  /** Diisi (nama pelanggan) bila kekurangan bayar otomatis dicatat sebagai piutang. */
  piutangAtasNama?: string;
  onConfirm: (bayar: number, kembalian: number, cetak: boolean) => void;
  onClose: () => void;
}

export default function PembayaranModal({
  jenisLabel,
  total,
  isCash,
  pembayaranLabel,
  initialBayar = 0,
  defaultCetak = true,
  saving = false,
  error,
  piutangAtasNama,
  onConfirm,
  onClose,
}: PembayaranModalProps) {
  const totalBulat = Math.round(total || 0);
  const [bayar, setBayar] = useState(initialBayar > 0 ? Math.round(initialBayar) : 0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const utama: Tombol = defaultCetak ? 'cetak' : 'simpan';
  const [pilih, setPilih] = useState<Tombol>(utama);

  useEffect(() => {
    if (isCash) inputRef.current?.select();
    else dialogRef.current?.focus();
  }, [isCash]);

  // Setelah gagal simpan, kembalikan fokus supaya shortcut tetap jalan.
  useEffect(() => {
    if (error) inputRef.current?.select();
  }, [error]);

  const kembalian = isCash ? bayar - totalBulat : 0;
  const kurang = isCash && bayar < totalBulat;
  // Kurang bayar otomatis masuk piutang pelanggan. Nominal kosong dianggap 0.
  const masukPiutang = kurang && !!piutangAtasNama;
  const bisaSimpan = !saving && (!kurang || masukPiutang);
  const saran = useMemo(() => saranNominal(totalBulat), [totalBulat]);

  function konfirmasi(cetak: boolean) {
    if (!bisaSimpan) {
      inputRef.current?.focus();
      return;
    }
    onConfirm(isCash ? bayar : 0, isCash ? Math.max(0, kembalian) : 0, cetak);
  }

  /** Susunan tombol: [Simpan][Simpan & Cetak] di atas [Batal]. */
  function pindahPilihan(key: string) {
    if (key === 'ArrowDown') setPilih('batal');
    else if (pilih === 'batal') { if (key === 'ArrowUp') setPilih(utama); }
    else if (key === 'ArrowLeft') setPilih('simpan');
    else if (key === 'ArrowRight') setPilih('cetak');
    // Lepaskan fokus dari tombol (mis. bekas Tab), supaya Enter mengikuti pilihan.
    (inputRef.current ?? dialogRef.current)?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    // Jangan sampai shortcut halaman (F8, panah, Enter di tabel) ikut jalan.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!saving) onClose();
    } else if (e.key === 'Enter') {
      // Enter pada tombol yang sedang fokus biarkan tombol itu sendiri.
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      e.preventDefault();
      if (pilih !== 'batal') konfirmasi(pilih === 'cetak');
      else if (!saving) onClose();
    } else if (e.key === 'F8') {
      e.preventDefault();
      konfirmasi(defaultCetak);
    } else if (e.key === 'F9') {
      e.preventDefault();
      konfirmasi(!defaultCetak);
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      pindahPilihan(e.key);
    } else if (/^(\d|Backspace)$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // Fokus sedang di luar input: pindahkan, ketikannya lalu masuk ke input.
      const input = inputRef.current;
      if (input && e.target !== input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  }

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 outline-none"
      onKeyDown={handleKeyDown}
      // Klik area kosong tidak boleh memindahkan fokus keluar dari popup.
      tabIndex={-1}
      role="dialog"
      aria-label={`Pembayaran ${jenisLabel}`}
      aria-modal="true"
    >
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-md overflow-hidden">
        <div className="bg-green-800 text-white px-4 py-2 font-bold text-sm flex justify-between items-center">
          <span>PEMBAYARAN {jenisLabel}</span>
          <button onClick={onClose} disabled={saving} className="hover:text-green-200 disabled:opacity-50">
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <p className="text-xs font-semibold text-gray-500">TOTAL {jenisLabel}</p>
            <p className="text-4xl font-bold text-green-900 text-right">Rp {fmt(totalBulat)}</p>
          </div>

          {isCash ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">NOMINAL BAYAR</label>
                <input
                  ref={inputRef}
                  inputMode="numeric"
                  value={bayar ? fmt(bayar) : ''}
                  placeholder="0"
                  onChange={(e) => {
                    const digit = e.target.value.replace(/\D/g, '').slice(0, 13);
                    setBayar(digit ? Number(digit) : 0);
                    // Habis mengetik nominal, Enter tidak boleh membatalkan.
                    if (pilih === 'batal') setPilih(utama);
                  }}
                  className="w-full border-2 border-gray-300 focus:border-green-600 rounded px-3 py-2 text-2xl font-bold text-right outline-none"
                />
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => { setBayar(totalBulat); inputRef.current?.focus(); }}
                    className="flex-1 border border-green-600 text-green-700 hover:bg-green-50 rounded px-2 py-1 text-xs font-semibold"
                  >
                    Uang Pas
                  </button>
                  {saran.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => { setBayar(v); inputRef.current?.focus(); }}
                      className="flex-1 border border-gray-300 hover:bg-gray-50 rounded px-2 py-1 text-xs"
                    >
                      {fmt(v)}
                    </button>
                  ))}
                </div>
              </div>

              <div className={`rounded px-3 py-2 ${kurang ? 'bg-red-50' : 'bg-green-50'}`}>
                <p className={`text-xs font-semibold ${kurang ? 'text-red-600' : 'text-gray-500'}`}>
                  {!kurang ? 'KEMBALIAN' : masukPiutang ? `MASUK PIUTANG ${piutangAtasNama}` : 'KURANG BAYAR'}
                </p>
                <p className={`text-3xl font-bold text-right ${kurang ? 'text-red-600' : 'text-green-800'}`}>
                  Rp {fmt(Math.abs(kembalian))}
                </p>
                {kurang && !piutangAtasNama && jenisLabel === 'PENJUALAN' && (
                  <p className="mt-1 text-xs text-red-700">
                    Untuk dicatat sebagai piutang, tutup (Esc) lalu pilih pelanggan (F10).
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm bg-orange-50 text-orange-700 rounded px-3 py-2">
              Pembayaran <strong>{pembayaranLabel || 'tempo'}</strong> — tidak ada pembayaran tunai saat ini,
              seluruh total dicatat sebagai {jenisLabel === 'PEMBELIAN' ? 'hutang' : 'piutang'}.
            </p>
          )}

          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">{error}</p>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              onFocus={() => setPilih('simpan')}
              type="button"
              onClick={() => konfirmasi(false)}
              disabled={!bisaSimpan}
              className={`${pilih === 'simpan' ? TERPILIH : ''} outline-none rounded py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                defaultCetak
                  ? 'border border-green-700 text-green-800 hover:bg-green-50'
                  : 'bg-green-700 hover:bg-green-800 text-white'
              }`}
            >
              {saving ? 'Menyimpan...' : `Simpan (${pilih === 'simpan' ? 'Enter' : defaultCetak ? 'F9' : 'F8'})`}
            </button>
            <button
              onFocus={() => setPilih('cetak')}
              type="button"
              onClick={() => konfirmasi(true)}
              disabled={!bisaSimpan}
              className={`${pilih === 'cetak' ? TERPILIH : ''} outline-none rounded py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                defaultCetak
                  ? 'bg-green-700 hover:bg-green-800 text-white'
                  : 'border border-green-700 text-green-800 hover:bg-green-50'
              }`}
            >
              {saving ? 'Menyimpan...' : `Simpan & Cetak (${pilih === 'cetak' ? 'Enter' : defaultCetak ? 'F8' : 'F9'})`}
            </button>
          </div>
          <button
            onFocus={() => setPilih('batal')}
            type="button"
            onClick={onClose}
            disabled={saving}
            className={`${pilih === 'batal' ? TERPILIH : ''} outline-none w-full rounded border border-gray-300 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50`}
          >
            Batal ({pilih === 'batal' ? 'Enter' : 'Esc'})
          </button>
        </div>
      </div>
    </div>
  );
}
