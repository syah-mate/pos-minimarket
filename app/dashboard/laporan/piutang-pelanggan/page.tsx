'use client';

import { useState, useCallback, useEffect } from 'react';
import jsPDF from 'jspdf';

// ─── Identitas perusahaan pada kop laporan ────────────────────────────────────
const PERUSAHAAN = {
  nama: 'Aba Bussines Centre',
  alamat: 'Graha Insan Kamil Sidoarjo Jawa Timur',
};

const SEMUA = '__semua__';

// ─── Types ────────────────────────────────────────────────────────────────────

interface BarisPiutang {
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
const fmtNum = (n: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n || 0);

function todayStr() {
  const d = new Date();
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** yyyy-mm-dd → dd/mm/yyyy (tanpa lewat Date, supaya tidak bergeser zona waktu). */
function fmtInputDate(s: string) {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

async function ambilPiutang(pelangganId?: string): Promise<BarisPiutang[]> {
  const qs = pelangganId ? `?pelangganId=${encodeURIComponent(pelangganId)}` : '';
  const res = await fetch(`/api/laporan/piutang-pelanggan${qs}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || `HTTP ${res.status}`);
  }
  const { data } = (await res.json()) as { data: BarisPiutang[] };
  return data || [];
}

/** Nama untuk dropdown & PDF; cabang diberi tanda supaya tidak tertukar dengan pelanggan. */
const namaTampil = (r: BarisPiutang) => (r.sumber === 'cabang' ? `[CAB] ${r.nama}` : r.nama);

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

/** Potong teks agar tidak melewati lebar kolom. */
function clip(pdf: jsPDF, text: string, maxWidth: number) {
  let s = text ?? '';
  if (pdf.getTextWidth(s) <= maxWidth) return s;
  while (s.length > 1 && pdf.getTextWidth(`${s}..`) > maxWidth) s = s.slice(0, -1);
  return `${s}..`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function LaporanPiutangPelangganPage() {
  const [pelangganId, setPelangganId] = useState(SEMUA);
  const [tglCetak, setTglCetak] = useState(todayStr());

  // Dropdown: hanya pelanggan & cabang yang masih punya piutang.
  const [opsiPelanggan, setOpsiPelanggan] = useState<BarisPiutang[]>([]);
  const [memuatOpsi, setMemuatOpsi] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [empty, setEmpty] = useState(false);
  const [pdfUrl, setPdfUrl] = useState('');

  useEffect(() => {
    let batal = false;
    ambilPiutang()
      .then((data) => { if (!batal) setOpsiPelanggan(data); })
      .catch((err: unknown) => { if (!batal) setError(err instanceof Error ? err.message : 'Gagal memuat pelanggan'); })
      .finally(() => { if (!batal) setMemuatOpsi(false); });
    return () => { batal = true; };
  }, []);

  /** Ganti PDF sambil melepas object URL lama supaya blob tidak menumpuk. */
  const replacePdfUrl = useCallback((next: string) => {
    setPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return next;
    });
  }, []);

  const buildPdf = useCallback(
    (rows: BarisPiutang[]) => {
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
    },
    [tglCetak]
  );

  const handleTampilkan = useCallback(async () => {
    setLoading(true);
    setError('');
    setEmpty(false);
    try {
      // Selalu ambil ulang supaya saldo yang dicetak adalah saldo terkini.
      const rows = await ambilPiutang(pelangganId === SEMUA ? undefined : pelangganId);
      if (rows.length === 0) {
        replacePdfUrl('');
        setEmpty(true);
        return;
      }
      const blob = buildPdf(rows).output('blob');
      replacePdfUrl(URL.createObjectURL(blob));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan');
    } finally {
      setLoading(false);
    }
  }, [pelangganId, buildPdf, replacePdfUrl]);

  const inputCls =
    'w-full border border-gray-300 rounded px-3 py-2 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none';

  return (
    <div className="h-full grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start lg:items-stretch overflow-y-auto lg:overflow-hidden">
      {/* ── Kiri: Filter ── */}
      <div className="bg-white rounded-xl shadow p-5 self-start">
        <h2 className="text-base font-bold text-gray-800 mb-4">Laporan Piutang Pelanggan</h2>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Pelanggan / Cabang</label>
            <select
              value={pelangganId}
              onChange={(e) => setPelangganId(e.target.value)}
              disabled={memuatOpsi}
              className={inputCls}
            >
              <option value={SEMUA}>Semua Pelanggan & Cabang</option>
              {opsiPelanggan.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.kode} — {namaTampil(p)}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-gray-400">Hanya pelanggan dan cabang yang masih punya piutang. Cabang bertanda [CAB].</p>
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
          <iframe key={pdfUrl} src={pdfUrl} className="w-full h-full border-0 block" title="Laporan Piutang Pelanggan" />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center text-gray-400 px-6">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="w-14 h-14 mb-3 text-gray-300">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m5.231 13.481L15 17.25m-4.5-15H5.625c-.621 0-1.125.504-1.125 1.125v16.5c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
            </svg>
            {empty && !loading ? (
              <p className="text-sm text-gray-500">Tidak ada pelanggan atau cabang yang memiliki piutang.</p>
            ) : (
              <p className="text-sm">Atur filter di sebelah kiri, lalu klik <strong>Tampilkan</strong>.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
