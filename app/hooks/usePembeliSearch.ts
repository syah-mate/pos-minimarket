'use client';

import { useCallback } from 'react';
import { pickList } from '@/lib/apiList';
import { useDebouncedFetch } from '@/app/hooks/useDebouncedFetch';

/** Pembeli pada transaksi penjualan: berasal dari master pelanggan atau master cabang. */
export interface PembeliOption {
  sumber: 'pelanggan' | 'cabang';
  _id: string;
  kode: string;
  nama: string;
  alamat: string;
  telp: string;
  /** null = tidak ada datanya (cabang tidak punya diskon penjualan). */
  diskonPenjualan: number | null;
  saldoPiutang: number;
}

interface CabangRow {
  _id: string;
  kodeCabang: string;
  namaCabang: string;
  alamatCabang: string;
  saldoPiutang?: number;
}

// Referensi stabil — dipakai sebagai dependency useDebouncedFetch.
// Pencarian dilakukan di server: daftar pelanggan dipaginasi, jadi filter di
// client hanya melihat 100 baris pertama.
const pelangganUrl = (q: string) => `/api/pelanggan?q=${encodeURIComponent(q.trim())}&limit=100`;
const cabangUrl = (q: string) => `/api/cabang?q=${encodeURIComponent(q.trim())}`;

const pickPelanggan = (json: unknown): PembeliOption[] =>
  pickList<Omit<PembeliOption, 'sumber'>>(json).map(p => ({ ...p, sumber: 'pelanggan' }));

/** Cabang disamakan bentuknya dengan pelanggan supaya bisa dipilih di picker yang sama. */
const pickCabang = (json: unknown): PembeliOption[] =>
  pickList<CabangRow>(json).map(c => ({
    _id: c._id, sumber: 'cabang', kode: c.kodeCabang, nama: c.namaCabang,
    alamat: c.alamatCabang, telp: '', diskonPenjualan: null, saldoPiutang: c.saldoPiutang ?? 0,
  }));

/** Cari pelanggan & cabang sekaligus, untuk picker. */
export function usePembeliSearch() {
  const pelanggan = useDebouncedFetch<PembeliOption>(pelangganUrl, pickPelanggan);
  const cabang = useDebouncedFetch<PembeliOption>(cabangUrl, pickCabang);
  const { search: cariPelanggan, searchNow: muatPelanggan } = pelanggan;
  const { search: cariCabang, searchNow: muatCabang } = cabang;

  const search = useCallback((q: string) => {
    cariPelanggan(q);
    cariCabang(q);
  }, [cariPelanggan, cariCabang]);

  const searchNow = useCallback((q: string) => {
    muatPelanggan(q);
    muatCabang(q);
  }, [muatPelanggan, muatCabang]);

  return {
    // Cabang di atas: jumlahnya sedikit, kalau di bawah tertimbun 100 baris pelanggan.
    list: [...cabang.list, ...pelanggan.list],
    loading: pelanggan.loading || cabang.loading,
    search,
    searchNow,
  };
}

/** Semua pelanggan & cabang yang kodenya persis sama (tidak peka huruf besar). */
export async function cariPembeliByKode(kode: string): Promise<PembeliOption[]> {
  const ambil = async (url: string, pick: (json: unknown) => PembeliOption[]) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return pick(await res.json());
  };
  const [pelanggan, cabang] = await Promise.all([
    ambil(pelangganUrl(kode), pickPelanggan),
    ambil(cabangUrl(kode), pickCabang),
  ]);
  const target = kode.trim().toLowerCase();
  return [...cabang, ...pelanggan].filter(p => p.kode.toLowerCase() === target);
}
