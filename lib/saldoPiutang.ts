import type { ClientSession } from 'mongoose';
import Pelanggan from '@/models/Pelanggan';
import Cabang from '@/models/Cabang';

/**
 * Tambah/kurangi `saldoPiutang` milik pembeli pada transaksi penjualan.
 *
 * `pelangganId` transaksi bisa menunjuk ke master pelanggan ATAU master cabang
 * (picker penjualan menampilkan keduanya). ObjectId unik lintas koleksi, jadi
 * cukup coba pelanggan dulu lalu cabang.
 */
export async function ubahSaldoPiutang(
  pelangganId: string,
  delta: number,
  session?: ClientSession
): Promise<void> {
  const update = { $inc: { saldoPiutang: delta } };
  const pelanggan = await Pelanggan.findByIdAndUpdate(pelangganId, update, { session });
  if (!pelanggan) await Cabang.findByIdAndUpdate(pelangganId, update, { session });
}
