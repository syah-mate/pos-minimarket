import { NextRequest, NextResponse } from "next/server";
import { isValidObjectId } from "mongoose";
import connectDB from "@/lib/db";
import Pelanggan from "@/models/Pelanggan";
import TerimaPiutang from "@/models/TerimaPiutang";
import { requireRole } from "@/lib/authz";

/**
 * Laporan piutang pelanggan — hanya pelanggan yang masih punya piutang.
 *
 * - TOT. SISA    = `Pelanggan.saldoPiutang`: saldo piutang berjalan (termasuk
 *                  saldo awal hasil import, bertambah dari penjualan tempo,
 *                  berkurang dari terima piutang & return potong piutang).
 * - TOT. BAYAR   = jumlah `TerimaPiutang.totalTerima` pelanggan tersebut.
 * - TOT. PIUTANG = SISA + BAYAR, supaya PIUTANG - BAYAR = SISA selalu cocok.
 *
 * Query: pelangganId — kosong = semua pelanggan.
 */

export interface BarisPiutang {
  _id: string;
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

    const pelanggan = await Pelanggan.find({
      saldoPiutang: { $gt: 0 },
      ...(pelangganId ? { _id: pelangganId } : {}),
    })
      .select("_id kode nama alamat saldoPiutang")
      .lean();

    const ids = pelanggan.map((p) => String(p._id));
    const bayar = ids.length
      ? await TerimaPiutang.aggregate<{ _id: string; total: number }>([
          { $match: { pelangganId: { $in: ids } } },
          { $group: { _id: "$pelangganId", total: { $sum: "$totalTerima" } } },
        ])
      : [];
    const bayarById = new Map(bayar.map((b) => [String(b._id), b.total || 0]));

    const data: BarisPiutang[] = pelanggan
      .map((p) => {
        const totSisa = p.saldoPiutang || 0;
        const totBayar = bayarById.get(String(p._id)) ?? 0;
        return {
          _id: String(p._id),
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
