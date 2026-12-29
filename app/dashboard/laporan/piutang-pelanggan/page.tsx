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

// ── Mode detail: satu blok per pelanggan, satu baris per faktur ──

const KOLOM_DETAIL: Kolom[] = [
  { label: 'NO. FAKTUR', w: 40, align: 'left' },
  { label: 'TANGGAL', w: 30, align: 'left' },
  { label: 'JATUH TEMPO', w: 30, align: 'left', merah: true },
  { label: 'BELANJA', w: 30, align: 'right' },
  { label: 'DIBAYAR', w: 30, align: 'right' },
  { label: 'SISA', w: 30, align: 'right' },
];
const DETAIL_X = posisiKolom(KOLOM_DETAIL, MARGIN_L);

const fmtTanggal = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });

function buildPdf(rows: BarisPiutang[], tglCetak: string, detail: boolean) {
  const pdf = new jsPDF('p', 'mm', 'a4');
  pdf.setProperties({
    title: 'Laporan Piutang Pelanggan',
    subject: `Per ${fmtInputDate(tglCetak)}`,
    author: PERUSAHAAN.nama,
  });

  const kolom = detail ? KOLOM_DETAIL : KOLOM;
  const xs = detail ? DETAIL_X : COL_X;

  const drawCells = (y: number, cells: string[], bold: boolean) => {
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
    drawCells(y, kolom.map((c) => c.label), true);
    pdf.line(MARGIN_L, y + 1.8, MARGIN_R, y + 1.8);
    y += 0.8;

    firstPage = false;
    return y + 5.5;
  };

  let y = drawHeader();

  /** Garis pemisah + baris total tebal. */
  const drawTotal = (cells: string[]) => {
    if (y > BOTTOM - 6) y = drawHeader();
    y -= 1.5;
    pdf.setLineWidth(0.3);
    pdf.line(MARGIN_L, y, MARGIN_R, y);
    y += 4.5;
    drawCells(y, cells, true);
    pdf.setLineWidth(0.5);
    pdf.line(MARGIN_L, y + 1.8, MARGIN_R, y + 1.8);
  };

  const drawRingkas = () => {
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
    drawTotal(['', 'TOTAL', '', '', fmtNum(total.piutang), fmtNum(total.bayar), fmtNum(total.sisa)]);
  };

  const drawDetail = () => {
    const total = { belanja: 0, sisa: 0 };

    for (const r of rows) {
      const faktur = r.faktur ?? [];
      const sisaFaktur = faktur.reduce((sum, f) => sum + f.sisa, 0);
      // Mis. saldo awal hasil import: ada piutang, tetapi tidak ada fakturnya.
      const luarFaktur = r.totSisa - sisaFaktur;
      const belanja = faktur.reduce((sum, f) => sum + f.belanja, 0) + luarFaktur;
      total.belanja += belanja;
      total.sisa += r.totSisa;

      // Nama pelanggan tidak boleh tertinggal sendirian di dasar halaman.
      if (y + ROW_H * 3 > BOTTOM) y = drawHeader();
      pdf.setFillColor(235, 235, 235);
      pdf.rect(MARGIN_L, y - 3.4, MARGIN_R - MARGIN_L, ROW_H, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(0, 0, 0);
      pdf.text(clip(pdf, `${namaTampil(r)}  (${r.kode})`, 130), MARGIN_L + 1, y);
      pdf.text(`SISA: ${fmtNum(r.totSisa)}`, MARGIN_R - 1, y, { align: 'right' });
      y += ROW_H + 0.5;

      for (const f of faktur) {
        // Baris faktur tidak boleh terpisah dari item pertamanya.
        if (y + ROW_H > BOTTOM) y = drawHeader();
        drawCells(
          y,
          [
            f.refNo,
            fmtTanggal(f.tanggal),
            f.jatuhTempo ? fmtTanggal(f.jatuhTempo) : '-',
            fmtNum(f.belanja),
            f.belanja > f.sisa ? fmtNum(f.belanja - f.sisa) : '-',
            fmtNum(f.sisa),
          ],
          false
        );
        y += ROW_H - 1;

        for (const it of f.items) {
          if (y > BOTTOM) y = drawHeader();
          // Di dalam loop: kop halaman baru mengganti font & warna.
          pdf.setFont('helvetica', 'normal');
          pdf.setTextColor(100, 100, 100);
          // Total baris hanya ditulis bila berbeda dari qty x harga (ada diskon).
          const diskon = it.total !== it.qty * it.harga ? ` = ${fmtNum(it.total)}` : '';
          pdf.text(clip(pdf, it.namaBarang, 68), MARGIN_L + 6, y);
          pdf.text(`${fmtNum(it.qty)} ${it.satuan} x ${fmtNum(it.harga)}${diskon}`, DETAIL_X[2], y);
          y += ROW_H - 1.2;
        }
        y += 2;
      }

      if (luarFaktur !== 0) {
        if (y > BOTTOM) y = drawHeader();
        drawCells(y, ['Saldo tanpa faktur', '', '', fmtNum(luarFaktur), '-', fmtNum(luarFaktur)], false);
        y += ROW_H;
      }

      if (y > BOTTOM) y = drawHeader();
      drawCells(y, ['Subtotal', '', '', fmtNum(belanja), fmtNum(belanja - r.totSisa), fmtNum(r.totSisa)], true);
      y += ROW_H + 2;
    }

    drawTotal(['TOTAL', '', '', fmtNum(total.belanja), fmtNum(total.belanja - total.sisa), fmtNum(total.sisa)]);
  };

  if (detail) drawDetail();
  else drawRingkas();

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
