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
  /** Isi kolom dicetak merah tebal (judulnya tetap hitam). */
  merah?: boolean;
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

/** Posisi x tiap kolom, berurutan mulai dari `kiri`. */
const posisiKolom = (kolom: Kolom[], kiri: number) =>
  kolom.map((_, i) => kiri + kolom.slice(0, i).reduce((s, c) => s + c.w, 0));

const COL_X = posisiKolom(KOLOM, MARGIN_L);

// ── Mode detail: baris faktur & baris item, menjorok bertingkat dan diapit "***" ──

const KOLOM_FAKTUR: Kolom[] = [
  { label: 'TANGGAL', w: 20, align: 'left' },
  { label: 'REF. PIUTANG', w: 24, align: 'left' },
  { label: 'TGL JT TEMPO', w: 22, align: 'left', merah: true },
  { label: 'SALES', w: 36, align: 'left' },
  { label: 'PIUTANG', w: 27, align: 'right' },
  { label: 'BAYAR', w: 22, align: 'right' },
  { label: 'SISA', w: 24, align: 'right' },
];
const FAKTUR_X = posisiKolom(KOLOM_FAKTUR, 20);

const KOLOM_ITEM: Kolom[] = [
  { label: 'KODE BARANG', w: 26, align: 'left' },
  { label: 'NAMA BARANG', w: 60, align: 'left' },
  { label: 'SATUAN', w: 18, align: 'left' },
  { label: 'QTY', w: 21, align: 'right' },
  { label: 'HARGA', w: 22, align: 'right' },
  { label: 'TOTAL', w: 24, align: 'right' },
];
const ITEM_X = posisiKolom(KOLOM_ITEM, 24);
const BINTANG_R = 195;

const fmtTanggal = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });

function buildPdf(rows: BarisPiutang[], tglCetak: string, detail: boolean) {
  const pdf = new jsPDF('p', 'mm', 'a4');
  pdf.setProperties({
    title: 'Laporan Piutang Pelanggan',
    subject: `Per ${fmtInputDate(tglCetak)}`,
    author: PERUSAHAAN.nama,
  });

  const drawCells = (y: number, cells: string[], bold: boolean, kolom = KOLOM, xs = COL_X) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(0, 0, 0);
    kolom.forEach((c, i) => {
      const text = cells[i] ?? '';
      if (!text) return;
      if (c.merah && !bold) {
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(255, 0, 0);
        pdf.text(clip(pdf, text, c.w - 2), xs[i], y);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(0, 0, 0);
        return;
      }
      if (c.align === 'right') {
        pdf.text(clip(pdf, text, c.w - 2), xs[i] + c.w - 1, y, { align: 'right' });
      } else if (c.align === 'center') {
        pdf.text(clip(pdf, text, c.w - 2), xs[i] + c.w / 2, y, { align: 'center' });
      } else {
        pdf.text(clip(pdf, text, c.w - 2), xs[i], y);
      }
    });
  };

  /** Baris faktur / item pada mode detail, diapit "***". */
  const drawSub = (y: number, cells: string[], bold: boolean, kolom: Kolom[], xs: number[]) => {
    drawCells(y, cells, bold, kolom, xs);
    pdf.text('***', xs[0] - 1, y, { align: 'right' });
    pdf.text('***', BINTANG_R, y);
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
    if (detail) {
      y += ROW_H;
      drawSub(y, KOLOM_FAKTUR.map((c) => c.label), true, KOLOM_FAKTUR, FAKTUR_X);
      y += ROW_H;
      drawSub(y, KOLOM_ITEM.map((c) => c.label), true, KOLOM_ITEM, ITEM_X);
      pdf.line(MARGIN_L, y + 1.8, MARGIN_R, y + 1.8);
      y += 0.8;
    }

    firstPage = false;
    return y + 5.5;
  };

  let y = drawHeader();
  const total = { piutang: 0, bayar: 0, sisa: 0 };

  /** Faktur belum lunas milik satu pelanggan beserta item penjualannya. */
  const drawDetail = (r: BarisPiutang) => {
    if (!r.faktur?.length) {
      // Mis. saldo awal hasil import: ada piutang, tetapi tidak ada fakturnya.
      if (y > BOTTOM) y = drawHeader();
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(7);
      pdf.setTextColor(120, 120, 120);
      pdf.text('Tidak ada faktur penjualan (saldo awal)', FAKTUR_X[0], y);
      y += ROW_H;
      return;
    }

    for (const f of r.faktur) {
      // Baris faktur tidak boleh terpisah dari item pertamanya.
      if (y + ROW_H > BOTTOM) y = drawHeader();
      drawSub(
        y,
        [
          fmtTanggal(f.tanggal),
          f.refNo,
          f.jatuhTempo ? fmtTanggal(f.jatuhTempo) : '',
          f.sales || 'SALES UMUM',
          fmtNum(f.piutang),
          f.bayar ? fmtNum(f.bayar) : '',
          fmtNum(f.sisa),
        ],
        false,
        KOLOM_FAKTUR,
        FAKTUR_X
      );
      y += ROW_H;
      for (const it of f.items) {
        if (y > BOTTOM) y = drawHeader();
        drawSub(
          y,
          [it.kodeBarang, it.namaBarang, it.satuan, fmtNum(it.qty), fmtNum(it.harga), fmtNum(it.total)],
          false,
          KOLOM_ITEM,
          ITEM_X
        );
        y += ROW_H;
      }
    }
  };

  rows.forEach((r, i) => {
    // Mode detail: baris pelanggan ikut pindah halaman bersama faktur pertamanya.
    if (y + (detail ? ROW_H * 2 : 0) > BOTTOM) y = drawHeader();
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
    if (detail) drawDetail(r);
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

async function buatPdf(tglCetak: string, pelangganId: string, detail: boolean) {
  const rows = await ambilPiutang({
    ...(pelangganId ? { pelangganId } : {}),
    ...(detail ? { detail: '1' as const } : {}),
  });
  return rows.length ? buildPdf(rows, tglCetak, detail) : null;
}

export default function LaporanPiutangPage() {
  return <LaporanPiutang judul="Laporan Piutang" muatOpsi={muatOpsi} buatPdf={buatPdf} />;
}
