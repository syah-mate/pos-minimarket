import type { ClientSession, Model } from "mongoose";
import Barang from "@/models/Barang";
import KoreksiStok, { type IKoreksiStok, type IKoreksiStokItem } from "@/models/KoreksiStok";
import ReturnPembelian from "@/models/ReturnPembelian";
import ReturnPenjualan from "@/models/ReturnPenjualan";
import TerimaReturn from "@/models/TerimaReturn";
import TransaksiBeli from "@/models/TransaksiBeli";
import TransaksiJual from "@/models/TransaksiJual";

/** Koreksi ditolak karena keadaan stok/transaksi (HTTP 409); pesannya untuk pengguna. */
export class KoreksiDitolakError extends Error {}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyModel = Model<any>;

/** Semua transaksi yang mengubah stok, beserta letak `barangId`-nya. */
const SUMBER_MUTASI: { model: AnyModel; label: string; field: string }[] = [
  { model: TransaksiJual, label: "penjualan", field: "items.barangId" },
  { model: TransaksiBeli, label: "pembelian", field: "items.barangId" },
  { model: ReturnPenjualan, label: "return penjualan", field: "items.barangId" },
  { model: ReturnPembelian, label: "return pembelian", field: "barangId" },
  { model: TerimaReturn, label: "terima return", field: "barangId" },
  { model: KoreksiStok, label: "koreksi stok", field: "items.barangId" },
];

type ItemKoreksi = Pick<IKoreksiStokItem, "barangId" | "namaBarang" | "stokKini" | "selisih">;

/**
 * Set stok barang ke `stokKini` tiap item. `stokLalu` dan `selisih` dihitung dari
 * stok di database, bukan dari kiriman form: stok bisa berubah selagi form
 * terbuka, dan selisih inilah yang dikembalikan saat koreksi dihapus.
 */
export async function terapkanKoreksi<T extends { barangId: string; namaBarang?: string; stokKini: number }>(
  items: T[],
  session: ClientSession
): Promise<(T & { stokLalu: number; selisih: number })[]> {
  const hasil: (T & { stokLalu: number; selisih: number })[] = [];
  for (const item of items) {
    const stokKini = Number(item.stokKini);
    if (!Number.isFinite(stokKini)) {
      throw new KoreksiDitolakError(`Stok kini ${item.namaBarang ?? ""} tidak valid.`);
    }
    const lama = await Barang.findByIdAndUpdate(item.barangId, { stok: stokKini }, { session }).select("stok");
    if (!lama) throw new KoreksiDitolakError(`Barang ${item.namaBarang ?? ""} tidak ditemukan di master.`);
    const stokLalu = lama.stok || 0;
    hasil.push({ ...item, stokKini, stokLalu, selisih: stokKini - stokLalu });
  }
  return hasil;
}

/**
 * Kembalikan selisih koreksi ke stok barang (bukan memasang lagi stok lama), jadi
 * transaksi setelah koreksi tetap terhitung. Ditolak bila stok menjadi minus,
 * kecuali `bolehMinus` (edit: stoknya langsung dipasang ulang sesudah ini).
 * Barang yang sudah dihapus dari master dilewati.
 */
export async function kembalikanSelisih(
  items: ItemKoreksi[],
  session: ClientSession,
  { bolehMinus = false } = {}
): Promise<void> {
  const perBarang = new Map<string, { nama: string; selisih: number }>();
  for (const it of items) {
    const ada = perBarang.get(it.barangId);
    perBarang.set(it.barangId, { nama: it.namaBarang, selisih: (ada?.selisih ?? 0) + (it.selisih || 0) });
  }

  const kurang: string[] = [];
  for (const [barangId, { nama, selisih }] of perBarang) {
    if (!selisih) continue;
    const barang = await Barang.findById(barangId).select("stok").session(session);
    if (!barang) continue;
    if (!bolehMinus && selisih > 0 && barang.stok < selisih) {
      kurang.push(`${nama} (stok ${barang.stok}, harus dikurangi ${selisih})`);
      continue;
    }
    await Barang.updateOne({ _id: barangId }, { $inc: { stok: -selisih } }, { session });
  }
  if (kurang.length) {
    throw new KoreksiDitolakError(`Koreksi tidak bisa dihapus karena stok akan minus: ${kurang.join(", ")}.`);
  }
}

/**
 * Alasan koreksi tidak boleh diedit, atau null bila boleh. Koreksi terkunci begitu
 * salah satu barangnya punya transaksi yang dibuat setelah koreksi itu, atau
 * stoknya sudah berbeda dari stok kini (mis. transaksi lama diedit/dihapus, atau
 * stok diubah dari master) — stok lalu & kininya sudah tidak relevan.
 */
export async function alasanTidakBisaEdit(
  koreksi: Pick<IKoreksiStok, "createdAt" | "items"> & { _id: unknown },
  session?: ClientSession
): Promise<string | null> {
  const items = new Map(koreksi.items.map((it) => [it.barangId, it]));
  const ids = [...items.keys()];

  for (const { model, label, field } of SUMBER_MUTASI) {
    const trx = await model
      .findOne({ [field]: { $in: ids }, createdAt: { $gt: koreksi.createdAt }, _id: { $ne: koreksi._id } })
      .select(`refNo ${field}`)
      .session(session ?? null)
      .lean<{ refNo: string; barangId?: string; items?: { barangId: string }[] }>();
    if (!trx) continue;
    const kena = trx.barangId ?? trx.items?.find((it) => items.has(it.barangId))?.barangId ?? "";
    return `Koreksi tidak bisa diedit: ${items.get(kena)?.namaBarang ?? "barang"} sudah ada transaksi ${label} (${trx.refNo}) setelah koreksi ini.`;
  }

  const barang = await Barang.find({ _id: { $in: ids } }).select("stok").session(session ?? null).lean();
  for (const b of barang) {
    const it = items.get(String(b._id));
    if (it && b.stok !== it.stokKini) {
      return `Koreksi tidak bisa diedit: stok ${it.namaBarang} sudah berubah sejak koreksi ini (stok kini di koreksi ${it.stokKini}, sekarang ${b.stok}).`;
    }
  }
  return null;
}
