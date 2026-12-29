/**
 * Nominal bayar & kembalian transaksi jual/beli, dihitung ulang di server.
 *
 * - Pembayaran tempo (selain 'Cash'): tidak ada uang diterima saat transaksi,
 *   bayar = kembalian = 0.
 * - Cash tanpa `bayar` (klien lama / sumber lain): tidak tercatat, 0 / 0.
 * - Cash dengan `bayar`: harus >= grandTotal; kembalian = bayar - grandTotal.
 * - 'Kredit' (penjualan cash kurang bayar): 0 <= bayar < grandTotal; sisanya piutang.
 *
 * Kas dibukukan sebesar uang masuk bersih (Cash: grandTotal, Kredit: bayar).
 */
export type HasilBayar =
  | { ok: true; bayar: number; kembalian: number }
  | { ok: false; error: string };

export function hitungBayar(
  pembayaran: unknown, grandTotal: unknown, bayarRaw: unknown, pelangganId?: unknown,
): HasilBayar {
  if (pembayaran === 'Kredit') {
    if (!pelangganId) return { ok: false, error: 'Pilih pelanggan untuk mencatat kekurangan sebagai piutang.' };
    const bayar = Math.round(Number(bayarRaw) || 0);
    if (bayar < 0 || bayar >= Math.round(Number(grandTotal) || 0)) {
      return { ok: false, error: 'Nominal bayar tidak valid untuk penjualan kurang bayar.' };
    }
    return { ok: true, bayar, kembalian: 0 };
  }
  if (pembayaran !== 'Cash') return { ok: true, bayar: 0, kembalian: 0 };
  if (bayarRaw == null || bayarRaw === '') return { ok: true, bayar: 0, kembalian: 0 };

  const bayar = Math.round(Number(bayarRaw));
  if (!Number.isFinite(bayar) || bayar < 0) return { ok: false, error: 'Nominal bayar tidak valid.' };
  if (bayar === 0) return { ok: true, bayar: 0, kembalian: 0 };

  const total = Math.round(Number(grandTotal) || 0);
  if (bayar < total) {
    return { ok: false, error: `Nominal bayar kurang dari total (${bayar} < ${total}).` };
  }
  return { ok: true, bayar, kembalian: bayar - total };
}
