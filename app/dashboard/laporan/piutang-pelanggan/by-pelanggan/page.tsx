'use client';

import type { TagihanPelanggan } from '@/app/api/laporan/piutang-pelanggan/by-pelanggan/route';
import LaporanPiutang from '../_components/LaporanPiutang';
import { ambilPiutang } from '../_components/shared';
import { buildPdfTagihan } from './pdf';

async function ambilTagihan(pelangganIds: string[] = []): Promise<TagihanPelanggan[]> {
  const qs = pelangganIds.length ? `?pelangganId=${pelangganIds.join(',')}` : '';
  const res = await fetch(`/api/laporan/piutang-pelanggan/by-pelanggan${qs}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || `HTTP ${res.status}`);
  }
  const { data } = (await res.json()) as { data: TagihanPelanggan[] };
  return data || [];
}

/** Pilihan sama dengan rekap, tetapi keterangan "Tidak ada piutang" mengikuti faktur. */
async function muatOpsi() {
  const [opsi, tagihan] = await Promise.all([ambilPiutang({ semua: '1' }), ambilTagihan()]);
  const totalById = new Map(tagihan.map((t) => [t._id, t.total]));
  return opsi.map((o) => ({ ...o, totSisa: totalById.get(o._id) ?? 0 }));
}

async function buatPdf(tglCetak: string, pelangganIds: string[]) {
  const data = await ambilTagihan(pelangganIds);
  return data.length ? buildPdfTagihan(data, tglCetak) : null;
}

export default function LaporanPiutangByPelangganPage() {
  return (
    <LaporanPiutang
      judul="Laporan Piutang By Pelanggan"
      muatOpsi={muatOpsi}
      buatPdf={buatPdf}
      multiPelanggan
    />
  );
}
