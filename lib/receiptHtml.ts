import type { ReceiptData } from "@/types/electron";

// Struk HTML untuk cetak lewat browser (printer thermal 80mm via driver Windows).
// Isi & urutannya mengikuti electron/printer/layout.js agar struk dari web dan
// dari aplikasi desktop terlihat sama. File electron/ sengaja tidak diimpor:
// layout.js adalah modul CommonJS milik main process Electron.

const rp = (n: number | undefined) => "Rp" + Number(n || 0).toLocaleString("id-ID");

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Identitas toko untuk header struk. Payload boleh mengisi `store`; kalau tidak,
// pakai NEXT_PUBLIC_STORE_* (diisi saat build Next, sama untuk semua kasir).
function storeInfo(data: ReceiptData) {
  return {
    name: process.env.NEXT_PUBLIC_STORE_NAME,
    address: process.env.NEXT_PUBLIC_STORE_ADDRESS,
    phone: process.env.NEXT_PUBLIC_STORE_PHONE,
    ...(data.store || {}),
  };
}

const row = (label: string, value: string, cls = "") =>
  `<div class="row ${cls}"><span>${esc(label)}</span><span>${esc(value)}</span></div>`;

export function buildReceiptHtml(data: ReceiptData): string {
  const store = storeInfo(data);
  const parts: string[] = [];

  parts.push('<div class="center">');
  if (store.name) parts.push(`<div class="store">${esc(store.name)}</div>`);
  if (store.address) parts.push(`<div>${esc(store.address)}</div>`);
  if (store.phone) parts.push(`<div>${esc(store.phone)}</div>`);
  parts.push("</div><hr>");

  if (data.invoiceNo) parts.push(row("No", data.invoiceNo));
  if (data.date) parts.push(row("Tgl", data.date));
  if (data.cashier) parts.push(row("Kasir", data.cashier));
  parts.push("<hr>");

  for (const it of data.items || []) {
    parts.push(`<div class="item">${esc(it.name)}</div>`);
    parts.push(row(`  ${it.qty} x ${rp(it.price)}`, rp(it.total), "indent"));
  }
  parts.push("<hr>");

  if (data.subtotal != null) parts.push(row("Subtotal", rp(data.subtotal)));
  if (data.discount) parts.push(row("Diskon", rp(-Math.abs(data.discount))));
  if (data.tax) parts.push(row("PPN", rp(data.tax)));
  parts.push(row("TOTAL", rp(data.total), "total"));
  if (data.paid != null) parts.push(row("Bayar", rp(data.paid)));
  if (data.change != null) parts.push(row("Kembali", rp(data.change)));
  parts.push("<hr>");
  parts.push(`<div class="center">${esc(data.footer || "Terima kasih")}</div>`);

  // @page margin 0 menghilangkan header/footer bawaan Chrome (URL, tanggal).
  // Panjang kertas diatur driver (ukuran kertas roll), bukan oleh CSS.
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Struk</title>
<style>
  @page { margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: 80mm;
    padding: 2mm 4mm 4mm;
    font-family: "Consolas", "Courier New", monospace;
    font-size: 12px;
    line-height: 1.35;
  }
  .center { text-align: center; }
  .store { font-size: 16px; font-weight: bold; }
  .row { display: flex; justify-content: space-between; gap: 2mm; }
  .row span:last-child { text-align: right; white-space: nowrap; }
  .indent span:first-child { padding-left: 2mm; }
  .item { word-break: break-word; }
  .total { font-weight: bold; font-size: 14px; }
  hr { border: 0; border-top: 1px dashed #000; margin: 1.5mm 0; }
</style></head>
<body>${parts.join("")}</body></html>`;
}
