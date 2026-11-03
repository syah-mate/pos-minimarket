import { NextRequest, NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import connectDB from "@/lib/db";
import Barang, { IBarang } from "@/models/Barang";
import { requireRole } from "@/lib/authz";

/**
 * Data laporan stok dalam SATU request.
 *
 * Sebelumnya halaman mengambil master barang lewat /api/barang per 200 baris,
 * berurutan, dengan countDocuments + skip di tiap halaman — makin banyak barang,
 * makin lama (skip dalam bersifat kuadratik). Di sini filter dijalankan di
 * server dan hanya kolom yang dicetak yang dikirim.
 *
 * Query: kategori (kosong = semua), kosong=ya|tidak (ikutkan stok 0).
 */
const FIELDS =
  "_id kode nama kategori lokasi satuanJual stok " +
  "hargaBeli hargaJualToko hargaJualPartai hargaJualCabang";

export async function GET(request: NextRequest) {
  const auth = await requireRole(["admin", "kasir"]);
  if (!auth.ok) return auth.response;

  try {
    await connectDB();
    const sp = request.nextUrl.searchParams;
    const kategori = (sp.get("kategori") ?? "").trim();
    const ikutKosong = sp.get("kosong") !== "tidak";

    const filter: QueryFilter<IBarang> = {};
    if (kategori) filter.kategori = kategori;
    if (!ikutKosong) filter.stok = { $ne: 0 };

    // Urutan nama (bahasa Indonesia, abaikan huruf besar/kecil) dikerjakan
    // client, sama seperti sebelumnya.
    const data = await Barang.find(filter).select(FIELDS).lean();
    return NextResponse.json({ data });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal memuat laporan stok";
    return NextResponse.json({ message: msg }, { status: 500 });
  }
}
