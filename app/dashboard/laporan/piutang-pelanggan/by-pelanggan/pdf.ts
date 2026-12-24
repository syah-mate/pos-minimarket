import jsPDF from 'jspdf';
import type { TagihanPelanggan } from '@/app/api/laporan/piutang-pelanggan/by-pelanggan/route';
import { PERUSAHAAN, clip, fmtInputDate, fmtNum, namaTampil } from '../_components/shared';

// ─── Geometri laporan (mm, A4 portrait) ───────────────────────────────────────

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_L = 10;
const BOTTOM = 283;
const ROW_H = 5.5;
const MERAH = [220, 0, 0] as const;

const KOLOM = [
  { label: 'NO.', w: 9, align: 'left' },
  { label: 'Nama Pelanggan', w: 43, align: 'left' },
  { label: 'No. Faktur', w: 29, align: 'left' },
  { label: 'Tgl. Faktur', w: 20, align: 'left' },
  { label: 'Tgl. Jatuh Tempo', w: 25, align: 'left' },
  { label: 'Total Qty', w: 15, align: 'right' },
  { label: 'Jumlah', w: 25, align: 'right' },
  { label: 'Hasil Penagihan', w: 24, align: 'left' },
] as const;
const COL_X = KOLOM.map((_, i) => MARGIN_L + KOLOM.slice(0, i).reduce((s, c) => s + c.w, 0));
const TABLE_W = KOLOM.reduce((s, c) => s + c.w, 0);
const JUMLAH_R = COL_X[6] + KOLOM[6].w - 1.5;

function fmtTanggal(iso: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** yyyy-mm-dd → "Kamis 24/12/2026". */
function fmtHariTanggal(s: string) {
  if (!s) return '';
  const hari = new Date(`${s}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long' });
  return `${hari} ${fmtInputDate(s)}`;
}

/** Lembar penagihan: tiap pelanggan mulai di halaman baru (lanjut bila fakturnya banyak). */
export function buildPdfTagihan(data: TagihanPelanggan[], tglCetak: string) {
  const pdf = new jsPDF('p', 'mm', 'a4');
  pdf.setProperties({
    title: 'Laporan Penagihan Piutang Pelanggan',
    subject: `Per ${fmtInputDate(tglCetak)}`,
    author: PERUSAHAAN.nama,
  });

  const font = (style: 'normal' | 'bold' | 'italic', size: number) => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
  };

  /** Satu baris tabel bergaris; y = tepi atas baris. */
  const drawRow = (y: number, cells: readonly string[], bold = false) => {
    font(bold ? 'bold' : 'normal', 7.5);
    KOLOM.forEach((c, i) => {
      pdf.rect(COL_X[i], y, c.w, ROW_H);
      const text = clip(pdf, cells[i] ?? '', c.w - 2);
      if (!text) return;
      if (c.align === 'right') pdf.text(text, COL_X[i] + c.w - 1.5, y + 3.8, { align: 'right' });
      else pdf.text(text, COL_X[i] + 1.5, y + 3.8);
    });
  };

  /** Baris tanpa garis kolom: label di kiri, nilai di kolom Jumlah. */
  const drawRingkasan = (y: number, label: string, x: number, nilai: string, bold: boolean, merah: boolean) => {
    pdf.rect(MARGIN_L, y, TABLE_W, ROW_H);
    font(bold ? 'bold' : 'normal', 7.5);
    pdf.text(label, x, y + 3.8);
    font('bold', 7.5);
    if (merah) pdf.setTextColor(...MERAH);
    pdf.text(nilai, JUMLAH_R, y + 3.8, { align: 'right' });
    pdf.setTextColor(0, 0, 0);
  };

  /** Kop + judul kolom. Mengembalikan y baris data pertama. */
  const drawHeader = () => {
    pdf.setTextColor(0, 0, 0);
    pdf.setLineWidth(0.2);
    font('bold', 10);
    pdf.text(PERUSAHAAN.nama, MARGIN_L, 14);
    font('normal', 8);
    pdf.text(PERUSAHAAN.alamat, MARGIN_L, 19);
    font('bold', 9);
    pdf.text(`LAPORAN PENAGIHAN PIUTANG PELANGGAN ${PERUSAHAAN.nama}`, MARGIN_L, 28);
    font('normal', 8);
    pdf.text('KETERANGAN', MARGIN_L, 32.5);
    pdf.text(':', MARGIN_L + 27, 32.5);
    pdf.text('HARI / TANGGAL', MARGIN_L, 36.5);
    pdf.text(`: ${fmtHariTanggal(tglCetak)}`, MARGIN_L + 27, 36.5);

    let y = 39;
    drawRow(y, KOLOM.map((c) => c.label), true);
    y += ROW_H;
    drawRingkasan(y, 'Kode Pelanggan', COL_X[1] + 1.5, 'Total Piutang', true, true);
    return y + ROW_H;
  };

  data.forEach((t, idx) => {
    if (idx > 0) pdf.addPage();
    const halAwal = pdf.getNumberOfPages();
    let y = drawHeader();
    const halamanBaru = () => {
      pdf.addPage();
      y = drawHeader();
    };

    t.faktur.forEach((f, i) => {
      if (y + ROW_H > BOTTOM) halamanBaru();
      drawRow(y, [
        String(i + 1),
        namaTampil(t),
        f.refNo,
        fmtTanggal(f.tanggal),
        fmtTanggal(f.jatuhTempo),
        fmtNum(f.totalQty),
        fmtNum(f.jumlah),
      ]);
      y += ROW_H;
    });

    // Total & catatan tidak boleh terpisah halaman.
    if (y + ROW_H * 2 + 4 > BOTTOM) halamanBaru();
    drawRingkasan(y, t.kode, COL_X[1] + 1.5, fmtNum(t.total), false, true);
    y += ROW_H;
    drawRingkasan(y, 'TOTAL TAGIHAN', MARGIN_L + 1.5, fmtNum(t.total), true, false);
    y += ROW_H;
    font('italic', 7);
    pdf.text('Note : Hasil penagihan diisi manual oleh sales atau karyawan', MARGIN_L + 1.5, y + 3.5);

    // Nomor halaman per pelanggan, hanya bila tidak muat satu halaman.
    const jmlHal = pdf.getNumberOfPages() - halAwal + 1;
    for (let h = 0; jmlHal > 1 && h < jmlHal; h++) {
      pdf.setPage(halAwal + h);
      font('normal', 7);
      pdf.text(`Hal. ${h + 1} / ${jmlHal}`, PAGE_W / 2, PAGE_H - 6, { align: 'center' });
    }
  });

  return pdf;
}
