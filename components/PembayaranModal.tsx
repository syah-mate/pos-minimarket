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
 * Keyboard: Enter / F8 = tombol utama (mengikuti `defaultCetak`), F9 = tombol
 * simpan satunya, F4 = catat kekurangan sebagai piutang, Esc = batal.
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
  /** Diisi (nama pelanggan) bila kekurangan bayar boleh dicatat sebagai piutang. */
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
  const tombolRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isCash) inputRef.current?.select();
    else tombolRef.current?.focus();
  }, [isCash]);

  // Setelah gagal simpan, kembalikan fokus supaya shortcut tetap jalan.
  useEffect(() => {
    if (error) inputRef.current?.select();
  }, [error]);

  const kembalian = isCash ? bayar - totalBulat : 0;
  const kurang = isCash && bayar < totalBulat;
  // Edit transaksi kurang bayar: centangnya sudah aktif seperti saat disimpan.
  const [catatPiutang, setCatatPiutang] = useState(initialBayar > 0 && initialBayar < totalBulat);
  const bisaSimpan = !saving && (!kurang || (!!piutangAtasNama && catatPiutang));
  const saran = useMemo(() => saranNominal(totalBulat), [totalBulat]);

  function konfirmasi(cetak: boolean) {
    if (!bisaSimpan) {
      inputRef.current?.focus();
      return;
    }
    onConfirm(isCash ? bayar : 0, isCash ? Math.max(0, kembalian) : 0, cetak);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    // Jangan sampai shortcut halaman (F8, panah, Enter di tabel) ikut jalan.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!saving) onClose();
    } else if (e.key === 'Enter' || e.key === 'F8') {
      // Enter pada tombol yang sedang fokus biarkan tombol itu sendiri.
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'BUTTON') return;
      e.preventDefault();
      konfirmasi(defaultCetak);
    } else if (e.key === 'F9') {
      e.preventDefault();
      konfirmasi(!defaultCetak);
    } else if (e.key === 'F4' && piutangAtasNama) {
      e.preventDefault();
      setCatatPiutang((v) => !v);
    }
  }

  return (
    <div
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
                  {!kurang ? 'KEMBALIAN' : piutangAtasNama && catatPiutang ? 'MASUK PIUTANG' : 'KURANG BAYAR'}
                </p>
                <p className={`text-3xl font-bold text-right ${kurang ? 'text-red-600' : 'text-green-800'}`}>
                  Rp {fmt(Math.abs(kembalian))}
                </p>
                {kurang && piutangAtasNama && (
                  <label className="flex items-center gap-2 mt-1 text-xs font-semibold text-gray-700 cursor-pointer">
                    <input type="checkbox" checked={catatPiutang} onChange={(e) => setCatatPiutang(e.target.checked)} />
                    Catat kekurangan sebagai piutang {piutangAtasNama} (F4)
                  </label>
                )}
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
              ref={defaultCetak ? undefined : tombolRef}
              type="button"
              onClick={() => konfirmasi(false)}
              disabled={!bisaSimpan}
              className={`rounded py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                defaultCetak
                  ? 'border border-green-700 text-green-800 hover:bg-green-50'
                  : 'bg-green-700 hover:bg-green-800 text-white'
              }`}
            >
              {saving ? 'Menyimpan...' : `Simpan (${defaultCetak ? 'F9' : 'Enter'})`}
            </button>
            <button
              ref={defaultCetak ? tombolRef : undefined}
              type="button"
              onClick={() => konfirmasi(true)}
              disabled={!bisaSimpan}
              className={`rounded py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                defaultCetak
                  ? 'bg-green-700 hover:bg-green-800 text-white'
                  : 'border border-green-700 text-green-800 hover:bg-green-50'
              }`}
            >
              {saving ? 'Menyimpan...' : `Simpan & Cetak (${defaultCetak ? 'Enter' : 'F9'})`}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="w-full rounded border border-gray-300 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Batal (Esc)
          </button>
        </div>
      </div>
    </div>
  );
}
