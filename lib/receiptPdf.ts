import jsPDF from 'jspdf';
import type { ReceiptData } from '@/types/receipt';

// Struk / nota sebagai PDF selebar kertas thermal 80mm. Tinggi halaman
// mengikuti isi (satu halaman panjang, seperti kertas roll), jadi tidak ada
// potongan halaman di tengah struk. Hanya untuk diunduh / dikirim; cetak ke
// printer thermal memakai HTML (lihat receiptHtml.ts).

const PAGE_W = 80; // mm
const MARGIN_X = 5; // mm
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const LEFT = MARGIN_X;
const RIGHT = PAGE_W - MARGIN_X;
const CENTER = PAGE_W / 2;

const FONT = 'courier';
const SIZE_BASE = 8.5; // pt
const SIZE_STORE = 12;
const SIZE_TOTAL = 10.5;
const PT_TO_MM = 0.3528;
const LINE_H = (pt: number) => pt * PT_TO_MM * 1.35;

const num = (n: number | undefined) => Number(n || 0).toLocaleString('id-ID');
const rp = (n: number | undefined) => 'Rp ' + num(n);

export function storeInfo(data: ReceiptData) {
  return {
    name: process.env.NEXT_PUBLIC_STORE_NAME,
    address: process.env.NEXT_PUBLIC_STORE_ADDRESS,
    phone: process.env.NEXT_PUBLIC_STORE_PHONE,
    ...(data.store || {}),
  };
}

type Op = (doc: jsPDF, y: number) => number; // menggambar, kembalikan y berikutnya

// Susun daftar operasi gambar. Dijalankan dua kali: sekali untuk mengukur
// tinggi total, sekali lagi untuk menggambar di halaman dengan tinggi pas.
function buildOps(data: ReceiptData): Op[] {
  const store = storeInfo(data);
  const ops: Op[] = [];

  const text = (s: string, opts: { size?: number; bold?: boolean; align?: 'left' | 'center' } = {}): Op =>
    (doc, y) => {
      const size = opts.size ?? SIZE_BASE;
      doc.setFont(FONT, opts.bold ? 'bold' : 'normal').setFontSize(size);
      const lines: string[] = doc.splitTextToSize(s, CONTENT_W);
      const h = LINE_H(size);
      lines.forEach((ln, i) => {
        const yy = y + h * (i + 1) - h * 0.25;
        if (opts.align === 'center') doc.text(ln, CENTER, yy, { align: 'center' });
        else doc.text(ln, LEFT, yy);
      });
      return y + h * lines.length;
    };

  // Kiri–kanan dalam satu baris; teks kiri dibungkus bila terlalu panjang.
  const row = (left: string, right: string, opts: { size?: number; bold?: boolean; indent?: number } = {}): Op =>
    (doc, y) => {
      const size = opts.size ?? SIZE_BASE;
      const indent = opts.indent ?? 0;
      doc.setFont(FONT, opts.bold ? 'bold' : 'normal').setFontSize(size);
      const rightW = doc.getTextWidth(right);
      const leftW = Math.max(10, CONTENT_W - indent - rightW - 2);
      const lines: string[] = doc.splitTextToSize(left, leftW);
      const h = LINE_H(size);
      lines.forEach((ln, i) => doc.text(ln, LEFT + indent, y + h * (i + 1) - h * 0.25));
      doc.text(right, RIGHT, y + h - h * 0.25, { align: 'right' });
      return y + h * lines.length;
    };

  // Label rata dengan titik dua: "No      : INV-..."
  const LABEL_W = 9;
  const field = (label: string, value: string): Op =>
    text(`${label.padEnd(LABEL_W)} : ${value}`);

  const hr: Op = (doc, y) => {
    const yy = y + 1.2;
    doc.setLineWidth(0.2).setLineDashPattern([0.8, 0.6], 0).line(LEFT, yy, RIGHT, yy);
    doc.setLineDashPattern([], 0);
    return y + 2.4;
  };

  const gap = (mm: number): Op => (_doc, y) => y + mm;

  // ── Header toko
  if (store.name) ops.push(text(store.name, { size: SIZE_STORE, bold: true, align: 'center' }), gap(1));
  if (store.address) ops.push(text(store.address, { align: 'center' }));
  if (store.phone) ops.push(text(store.phone, { align: 'center' }));
  ops.push(hr);
  if (data.title) ops.push(text(data.title, { bold: true, align: 'center' }), hr);

  // ── Info transaksi
  if (data.invoiceNo) ops.push(field('No', data.invoiceNo));
  if (data.date) ops.push(field('Tanggal', data.date));
  if (data.cashier) ops.push(field(data.cashierLabel || 'Kasir', data.cashier));
  if (data.customer) ops.push(field(data.customerLabel || 'Pelanggan', data.customer));
  if (data.totalDebt != null) ops.push(row('Saldo Hutang', num(data.totalDebt), { bold: true }));
  ops.push(hr);

  // ── Item
  for (const it of data.items || []) {
    ops.push(text(it.name));
    ops.push(row(`${num(it.qty)} x ${num(it.price)}`, num(it.total), { indent: 3 }));
  }
  ops.push(hr);

  // ── Ringkasan
  const showSubtotal = !!data.discount || !!data.tax;
  if (showSubtotal && data.subtotal != null) ops.push(row('Subtotal', num(data.subtotal)));
  if (data.discount) ops.push(row('Diskon', '-' + num(Math.abs(data.discount))));
  if (data.tax) ops.push(row('PPN', num(data.tax)));
  ops.push(row('TOTAL', rp(data.total), { size: SIZE_TOTAL, bold: true }));
  if (data.paid != null) ops.push(row('Bayar', num(data.paid)));
  if (data.change != null) ops.push(row('Kembali', num(data.change)));
  if (data.remaining || data.status) ops.push(gap(1.5));
  if (data.remaining) ops.push(row('Sisa Tagihan', num(data.remaining), { bold: true }));
  if (data.status) ops.push(row('Status', data.status));
  if (data.note) ops.push(field('Ket', data.note));
  ops.push(hr);

  ops.push(text(data.footer || 'Terima kasih atas pembelian Anda', { align: 'center' }));
  return ops;
}

const TOP = 5;
const BOTTOM = 8;

function render(doc: jsPDF, ops: Op[]): number {
  return ops.reduce((y, op) => op(doc, y), TOP);
}

export function buildReceiptPdf(data: ReceiptData): jsPDF {
  const ops = buildOps(data);
  // Ukur dulu di dokumen sementara, lalu buat halaman dengan tinggi pas.
  const height = render(new jsPDF({ unit: 'mm', format: [PAGE_W, 1000] }), ops) + BOTTOM;
  const doc = new jsPDF({
    unit: 'mm',
    // Tinggi minimal > lebar: jsPDF menukar sisi bila halaman "portrait"
    // ternyata lebih lebar daripada tingginya.
    format: [PAGE_W, Math.max(height, PAGE_W + 10)],
    orientation: 'portrait',
  });
  const docTitle = data.title ? 'Nota' : 'Struk';
  doc.setProperties({ title: data.invoiceNo ? `${docTitle} ${data.invoiceNo}` : docTitle });
  render(doc, ops);
  return doc;
}
