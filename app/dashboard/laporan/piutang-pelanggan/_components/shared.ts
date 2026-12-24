import type jsPDF from 'jspdf';

// ─── Identitas perusahaan pada kop laporan ────────────────────────────────────
export const PERUSAHAAN = {
  nama: 'Aba Bussines Centre',
  alamat: 'Graha Insan Kamil Sidoarjo Jawa Timur',
};

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BarisPiutang {
  _id: string;
  sumber: 'pelanggan' | 'cabang';
  kode: string;
  nama: string;
  alamat: string;
  totPiutang: number;
  totBayar: number;
  totSisa: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** 1.234.567 atau 1.234.567,89 — mengikuti format angka pada laporan cetak. */
export const fmtNum = (n: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n || 0);

/** yyyy-mm-dd → dd/mm/yyyy (tanpa lewat Date, supaya tidak bergeser zona waktu). */
export function fmtInputDate(s: string) {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

export async function ambilPiutang(params: { pelangganId?: string; semua?: '1' } = {}): Promise<BarisPiutang[]> {
  const res = await fetch(`/api/laporan/piutang-pelanggan?${new URLSearchParams(params)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || `HTTP ${res.status}`);
  }
  const { data } = (await res.json()) as { data: BarisPiutang[] };
  return data || [];
}

/** Nama untuk dropdown & PDF; cabang diberi tanda supaya tidak tertukar dengan pelanggan. */
export const namaTampil = (r: Pick<BarisPiutang, 'sumber' | 'nama'>) => (r.sumber === 'cabang' ? `[CAB] ${r.nama}` : r.nama);

/** Potong teks agar tidak melewati lebar kolom. */
export function clip(pdf: jsPDF, text: string, maxWidth: number) {
  let s = text ?? '';
  if (pdf.getTextWidth(s) <= maxWidth) return s;
  while (s.length > 1 && pdf.getTextWidth(`${s}..`) > maxWidth) s = s.slice(0, -1);
  return `${s}..`;
}
