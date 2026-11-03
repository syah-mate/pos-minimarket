import type { PrinterErrorCode, ReceiptData } from "@/types/electron";
import { buildReceiptHtml } from "@/lib/receiptHtml";

export function isElectron(): boolean {
  return typeof window !== "undefined" && !!window.electronAPI?.isElectron;
}

// User-facing Indonesian messages. Raw technical detail stays in main-process
// logs; users never see "Error invoking remote method ...".
const MESSAGES: Record<PrinterErrorCode, string> = {
  RPP02N_NOT_FOUND:
    "Printer RPP02N tidak ditemukan. Pastikan printer menyala dan Bluetooth aktif.",
  BLUETOOTH_OFF: "Bluetooth mati. Aktifkan Bluetooth lalu coba lagi.",
  BLUETOOTH_UNSUPPORTED: "Perangkat ini tidak mendukung Bluetooth BLE.",
  BLUETOOTH_PERMISSION_DENIED:
    "Izin Bluetooth belum diberikan untuk aplikasi.",
  CONNECTION_FAILED: "Gagal terhubung ke printer RPP02N.",
  CHARACTERISTIC_NOT_FOUND:
    "Printer terhubung, tetapi jalur cetak tidak ditemukan.",
  WRITE_FAILED: "Terhubung ke printer, tetapi pengiriman struk gagal.",
  USB_NOT_FOUND:
    "Printer USB tidak ditemukan. Pastikan printer terhubung dan menyala.",
  USB_OPEN_FAILED: "Gagal membuka printer USB.",
  PRINT_FAILED: "Gagal mencetak struk.",
};

export class PrintFailedError extends Error {
  code?: PrinterErrorCode;
  detail?: string;
  constructor(code: PrinterErrorCode | undefined, detail?: string) {
    super((code && MESSAGES[code]) || detail || "Gagal mencetak struk.");
    this.name = "PrintFailedError";
    this.code = code;
    this.detail = detail;
  }
}

function assertOk(res: unknown): void {
  if (res && typeof res === "object" && "error" in res) {
    const { code, error } = res as { code?: PrinterErrorCode; error: string };
    throw new PrintFailedError(code, error);
  }
}

// Cetak lewat browser: struk HTML 80mm dirender di iframe tersembunyi lalu
// print(). Di Chrome yang dibuka dengan --kiosk-printing, struk langsung masuk
// ke printer default tanpa dialog (lihat docs/SETUP-PC-KASIR.md). Di Chrome
// biasa, dialog cetak tetap muncul.
function printViaBrowser(data: ReceiptData): Promise<{ ok: true; transport: "browser" }> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText =
      "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";

    let done = false;
    const cleanup = () => {
      // Beri jeda agar Chrome selesai menyerahkan job ke spooler sebelum
      // dokumen iframe dibuang.
      setTimeout(() => iframe.remove(), 1000);
    };
    const loadTimeout = setTimeout(() => {
      if (done) return;
      done = true;
      iframe.remove();
      reject(new PrintFailedError("PRINT_FAILED", "Struk tidak dapat disiapkan untuk dicetak."));
    }, 10000);

    iframe.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(loadTimeout);
      const win = iframe.contentWindow;
      if (!win) {
        iframe.remove();
        reject(new PrintFailedError("PRINT_FAILED", "Struk tidak dapat disiapkan untuk dicetak."));
        return;
      }
      try {
        win.focus();
        win.print(); // blok sampai job dikirim (kiosk) / dialog ditutup (biasa)
        resolve({ ok: true, transport: "browser" });
      } catch (e) {
        reject(new PrintFailedError("PRINT_FAILED", (e as Error).message));
      } finally {
        cleanup();
      }
    };

    iframe.srcdoc = buildReceiptHtml(data);
    document.body.appendChild(iframe);
  });
}

// Electron → IPC ke main process (ESC/POS langsung, tidak berubah).
// Browser   → struk HTML + print() (driver printer Windows).
export async function printReceipt(data: ReceiptData) {
  if (!isElectron()) {
    if (typeof window === "undefined") {
      throw new Error("Cetak struk hanya dapat dijalankan di browser.");
    }
    return printViaBrowser(data);
  }
  const res = await window.electronAPI!.printReceipt(data);
  assertOk(res);
  return res;
}

export async function testBluetoothPrint() {
  if (!isElectron()) {
    throw new Error("Fitur ini hanya tersedia di aplikasi desktop (Electron).");
  }
  const res = await window.electronAPI!.testBluetooth();
  assertOk(res);
  return res;
}
