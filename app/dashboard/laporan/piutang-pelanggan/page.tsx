'use client';

import jsPDF from 'jspdf';
import LaporanPiutang from './_components/LaporanPiutang';
import {
  PERUSAHAAN,
  ambilPiutang,
  clip,
  fmtInputDate,
  fmtNum,
  namaTampil,
  type BarisPiutang,
} from './_components/shared';

// ─── Geometri laporan (mm, A4 portrait) ───────────────────────────────────────

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN_L = 10;
const BOTTOM = 285;
const ROW_H = 5;

interface Kolom {
  label: string;
  w: number;
  align: 'left' | 'right' | 'center';
}

const KOLOM: Kolom[] = [
  { label: 'NO.', w: 8, align: 'center' },
  { label: 'KD PELANGGAN', w: 22, align: 'left' },
  { label: 'NAMA PELANGGAN', w: 46, align: 'left' },
  { label: 'ALAMAT', w: 42, align: 'left' },
  { label: 'TOT. PIUTANG', w: 25, align: 'right' },
  { label: 'TOT. BAYAR', w: 22, align: 'right' },
  { label: 'TOT. SISA', w: 25, align: 'right' },
];
const MARGIN_R = MARGIN_L + KOLOM.reduce((s, c) => s + c.w, 0);

const COL_X: number[] = (() => {
  const xs: number[] = [];
  let x = MARGIN_L;
  for (const c of KOLOM) {
    xs.push(x);
    x += c.w;
  }
  return xs;
})();

function buildPdf(rows: BarisPiutang[], tglCetak: string) {
  const pdf = new jsPDF('p', 'mm', 'a4');
  pdf.setProperties({
    title: 'Laporan Piutang Pelanggan',
    subject: `Per ${fmtInputDate(tglCetak)}`,
    author: PERUSAHAAN.nama,
  });

  const drawCells = (y: number, cells: string[], bold: boolean) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(0, 0, 0);
    KOLOM.forEach((c, i) => {
      const text = cells[i] ?? '';
      if (!text) return;
      if (c.align === 'right') {
        pdf.text(clip(pdf, text, c.w - 2), COL_X[i] + c.w - 1, y, { align: 'right' });
      } else if (c.align === 'center') {
        pdf.text(clip(pdf, text, c.w - 2), COL_X[i] + c.w / 2, y, { align: 'center' });
      } else {
        pdf.text(clip(pdf, text, c.w - 2), COL_X[i], y);
      }
    });
  };

  let firstPage = true;

  /** Kop (halaman 1) + judul kolom. Mengembalikan y baris data pertama. */
  const drawHeader = (): number => {
    if (!firstPage) pdf.addPage();
    let y = 14;

    if (firstPage) {
      pdf.setTextColor(0, 0, 0);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(PERUSAHAAN.nama, MARGIN_L, y);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(90, 90, 90);
      pdf.text(PERUSAHAAN.alamat, MARGIN_L, y + 4);

      // Judul digarisbawahi, seperti laporan lama.
      pdf.setTextColor(0, 0, 0);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.text('LAPORAN PIUTANG PELANGGAN', MARGIN_L, y + 13);
      pdf.setLineWidth(0.3);
      pdf.line(MARGIN_L, y + 14, MARGIN_L + pdf.getTextWidth('LAPORAN PIUTANG PELANGGAN'), y + 14);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.text('TANGGAL CETAK', MARGIN_L, y + 17.5);
      pdf.text(`: ${fmtInputDate(tglCetak)}`, MARGIN_L + 26, y + 17.5);

      y += 24;
    }

    pdf.setLineWidth(0.3);
    pdf.line(MARGIN_L, y - 3.5, MARGIN_R, y - 3.5);
    drawCells(y, KOLOM.map((c) => c.label), true);

    firstPage = false;
    return y + 5.5;
  };

  let y = drawHeader();
  const total = { piutang: 0, bayar: 0, sisa: 0 };

  rows.forEach((r, i) => {
    if (y > BOTTOM) y = drawHeader();
    total.piutang += r.totPiutang;
    total.bayar += r.totBayar;
    total.sisa += r.totSisa;
    drawCells(
      y,
      [
        String(i + 1),
        r.kode,
        namaTampil(r),
        r.alamat,
        fmtNum(r.totPiutang),
        // Belum pernah membayar → dikosongkan, seperti laporan lama.
        r.totBayar ? fmtNum(r.totBayar) : '',
        fmtNum(r.totSisa),
      ],
      false
    );
    y += ROW_H;
  });

  // ── Baris TOTAL ──
  if (y > BOTTOM - 6) y = drawHeader();
  y -= 1.5;
  pdf.setLineWidth(0.3);
  pdf.line(MARGIN_L, y, MARGIN_R, y);
  y += 4.5;
  drawCells(
    y,
    ['', 'TOTAL', '', '', fmtNum(total.piutang), fmtNum(total.bayar), fmtNum(total.sisa)],
    true
  );
  pdf.setLineWidth(0.5);
  pdf.line(MARGIN_L, y + 1.8, MARGIN_R, y + 1.8);

  // ── Nomor halaman ──
  const totalHal = pdf.getNumberOfPages();
  for (let p = 1; p <= totalHal; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(120, 120, 120);
    pdf.text(`Hal. ${p} / ${totalHal}`, PAGE_W / 2, PAGE_H - 6, { align: 'center' });
  }

  return pdf;
}

// ─── Component ────────────────────────────────────────────────────────────────

const muatOpsi = () => ambilPiutang({ semua: '1' });

async function buatPdf(tglCetak: string, [pelangganId]: string[]) {
  const rows = await ambilPiutang(pelangganId ? { pelangganId } : {});
  return rows.length ? buildPdf(rows, tglCetak) : null;
}

export default function LaporanRekapPiutangPage() {
  return <LaporanPiutang judul="Laporan Rekap Piutang" muatOpsi={muatOpsi} buatPdf={buatPdf} />;
}
