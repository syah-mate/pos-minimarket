import { storeInfo } from '@/lib/receiptPdf';
import type { ReceiptData } from '@/types/receipt';

// Struk / nota sebagai dokumen HTML untuk dicetak ke printer thermal 80mm.
// Dicetak dari HTML (bukan PDF) supaya isi selalu mulai dari tepi atas kertas:
// PDF viewer menaruh halaman di tengah bila kertas driver lebih panjang dari
// struk, sehingga keluar kertas kosong di atas.
//
// Seluruh teks memakai huruf tebal hitam pekat; Courier biasa terlalu tipis
// dan tercetak pudar di printer thermal.

const num = (n: number | undefined) => Number(n || 0).toLocaleString('id-ID');

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);

// Sengaja TANPA "size" di @page: bila ukuran halaman ditentukan di sini dan
// berbeda dari kertas driver, browser bisa menskala / menengahkan lagi.
const CSS = `
  @page { margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 100%; max-width: 80mm; padding: 2mm 5mm 4mm;
    font: 700 9pt/1.35 'Courier New', Courier, monospace;
    color: #000; background: #fff; overflow-wrap: anywhere;
  }
  .center { text-align: center; }
  .store { font-size: 13pt; }
  .total { font-size: 11.5pt; }
  .gap { margin-top: 1.5mm; }
  .hr { border-top: 0.4mm dashed #000; margin: 1mm 0; }
  .row, .field { display: flex; }
  .row { justify-content: space-between; gap: 2mm; }
  .row > :last-child { flex: none; }
  .field > :first-child { flex: none; width: 10ch; }
  .field > :last-child { flex: 1; min-width: 0; }
  .indent { padding-left: 3mm; }
  .item, .row, .field { break-inside: avoid; }
  @media screen {
    html { min-height: 100%; padding: 16px; background: #f3f4f6; }
    body { margin: 0 auto; box-shadow: 0 1px 4px rgba(0, 0, 0, .25); }
  }
`;

const HR = '<div class="hr"></div>';
const center = (s: string, cls = '') => `<div class="center ${cls}">${esc(s)}</div>`;
const row = (left: string, right: string, cls = '') =>
  `<div class="row ${cls}"><span>${esc(left)}</span><span>${esc(right)}</span></div>`;
const field = (label: string, value: string) =>
  `<div class="field"><span>${esc(label)}</span><span>: ${esc(value)}</span></div>`;

export function buildReceiptHtml(data: ReceiptData): string {
  const store = storeInfo(data);
  const out: string[] = [];

  // ── Header toko
  if (store.name) out.push(center(store.name, 'store'));
  if (store.address) out.push(center(store.address));
  if (store.phone) out.push(center(store.phone));
  out.push(HR);
  if (data.title) out.push(center(data.title), HR);

  // ── Info transaksi
  if (data.invoiceNo) out.push(field('No', data.invoiceNo));
  if (data.date) out.push(field('Tanggal', data.date));
  if (data.cashier) out.push(field(data.cashierLabel || 'Kasir', data.cashier));
  if (data.customer) out.push(field(data.customerLabel || 'Pelanggan', data.customer));
  if (data.totalDebt != null) out.push(row('Saldo Hutang', num(data.totalDebt)));
  out.push(HR);

  // ── Item
  for (const it of data.items || []) {
    out.push(
      `<div class="item"><div>${esc(it.name)}</div>` +
      row(`${num(it.qty)} x ${num(it.price)}`, num(it.total), 'indent') +
      '</div>',
    );
  }
  out.push(HR);

  // ── Ringkasan
  const showSubtotal = !!data.discount || !!data.tax;
  if (showSubtotal && data.subtotal != null) out.push(row('Subtotal', num(data.subtotal)));
  if (data.discount) out.push(row('Diskon', '-' + num(Math.abs(data.discount))));
  if (data.tax) out.push(row('PPN', num(data.tax)));
  out.push(row('TOTAL', 'Rp ' + num(data.total), 'total'));
  if (data.paid != null) out.push(row('Bayar', num(data.paid)));
  if (data.change != null) out.push(row('Kembali', num(data.change)));
  if (data.remaining || data.status) out.push('<div class="gap"></div>');
  if (data.remaining) out.push(row('Sisa Tagihan', num(data.remaining)));
  if (data.status) out.push(row('Status', data.status));
  if (data.note) out.push(field('Ket', data.note));
  out.push(HR);

  out.push(center(data.footer || 'Terima kasih atas pembelian Anda'));

  return (
    '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">' +
    `<title>${esc(receiptTitle(data))}</title><style>${CSS}</style></head>` +
    `<body>${out.join('')}</body></html>`
  );
}

export function receiptTitle(data: ReceiptData): string {
  const kind = data.title ? 'Nota' : 'Struk';
  return data.invoiceNo ? `${kind} ${data.invoiceNo}` : kind;
}
