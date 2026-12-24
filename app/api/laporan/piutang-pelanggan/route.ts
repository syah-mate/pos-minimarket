import { NextRequest, NextResponse } from "next/server";
import { isValidObjectId } from "mongoose";
import connectDB from "@/lib/db";
import Pelanggan from "@/models/Pelanggan";
import Cabang from "@/models/Cabang";
import TerimaPiutang from "@/models/TerimaPiutang";
import { requireRole } from "@/lib/authz";

/**
 * Laporan piutang pelanggan & cabang — hanya yang masih punya piutang.
 *
 * - TOT. SISA    = `saldoPiutang` di master pelanggan/cabang: saldo piutang berjalan (termasuk
 *                  saldo awal hasil import, bertambah dari penjualan tempo,
 *                  berkurang dari terima piutang & return potong piutang).
 * - TOT. BAYAR   = jumlah `TerimaPiutang.totalTerima` pelanggan/cabang tersebut.
 * - TOT. PIUTANG = SISA + BAYAR, supaya PIUTANG - BAYAR = SISA selalu cocok.
 *
 * Query:
 * - pelangganId (id pelanggan atau cabang) — kosong = semua.
 * - semua=1 — sertakan juga yang tidak punya piutang (untuk pilihan filter).
 */

export interface BarisPiutang {
  _id: string;
  sumber: "pelanggan" | "cabang";
  kode: string;
  nama: string;
  alamat: string;
  totPiutang: number;
  totBayar: number;
  totSisa: number;
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(["admin", "kasir"]);
  if (!auth.ok) return auth.response;

  try {
    await connectDB();
    const pelangganId = (request.nextUrl.searchParams.get("pelangganId") ?? "").trim();
    if (pelangganId && !isValidObjectId(pelangganId)) {
      return NextResponse.json({ message: "pelangganId tidak valid" }, { status: 400 });
    }

    const semua = request.nextUrl.searchParams.get("semua") === "1";
    const filter = {
      ...(semua ? {} : { saldoPiutang: { $gt: 0 } }),
      ...(pelangganId ? { _id: pelangganId } : {}),
    };
    const [pelanggan, cabang] = await Promise.all([
      Pelanggan.find(filter).select("_id kode nama alamat saldoPiutang").lean(),
      Cabang.find(filter).select("_id kodeCabang namaCabang alamatCabang saldoPiutang").lean(),
    ]);
    const pembeli = [
      ...pelanggan.map((p) => ({
        _id: String(p._id), sumber: "pelanggan" as const,
        kode: p.kode, nama: p.nama, alamat: p.alamat, saldoPiutang: p.saldoPiutang,
      })),
      ...cabang.map((c) => ({
        _id: String(c._id), sumber: "cabang" as const,
        kode: c.kodeCabang, nama: c.namaCabang, alamat: c.alamatCabang, saldoPiutang: c.saldoPiutang,
      })),
    ];

    const ids = pembeli.map((p) => p._id);
    const bayar = ids.length
      ? await TerimaPiutang.aggregate<{ _id: string; total: number }>([
          { $match: { pelangganId: { $in: ids } } },
          { $group: { _id: "$pelangganId", total: { $sum: "$totalTerima" } } },
        ])
      : [];
    const bayarById = new Map(bayar.map((b) => [String(b._id), b.total || 0]));

    const data: BarisPiutang[] = pembeli
      .map((p) => {
        const totSisa = p.saldoPiutang || 0;
        const totBayar = bayarById.get(p._id) ?? 0;
        return {
          _id: p._id,
          sumber: p.sumber,
          kode: p.kode || "",
          nama: p.nama || "",
          alamat: p.alamat || "",
          totPiutang: totSisa + totBayar,
          totBayar,
          totSisa,
        };
      })
      // Urut kode apa adanya (001, 002, 0023, 004 …) seperti laporan lama.
      .sort((a, b) => (a.kode < b.kode ? -1 : a.kode > b.kode ? 1 : 0));

    return NextResponse.json({ data });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal memuat laporan piutang pelanggan";
    return NextResponse.json({ message: msg }, { status: 500 });
  }
}
