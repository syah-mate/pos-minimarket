import { NextRequest, NextResponse } from "next/server";
import { isValidObjectId } from "mongoose";
import connectDB from "@/lib/db";
import Pelanggan from "@/models/Pelanggan";
import Cabang from "@/models/Cabang";
import TerimaPiutang from "@/models/TerimaPiutang";
import TransaksiJual, { type IItemJual } from "@/models/TransaksiJual";
import ReturnPenjualan from "@/models/ReturnPenjualan";
import Barang from "@/models/Barang";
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
 * - detail=1 — sertakan faktur yang belum lunas beserta item penjualannya.
 */

export interface ItemFakturPiutang {
  kodeBarang: string;
  namaBarang: string;
  satuan: string;
  qty: number;
  harga: number;
  /** Subtotal baris, sudah dipotong diskon item. */
  total: number;
}

export interface FakturPiutang {
  refNo: string;
  tanggal: string;
  jatuhTempo: string | null;
  /** SPG pada faktur; kosong = tanpa sales. */
  sales: string;
  /** sisa + bayar, sama dengan cara hitung TOT. PIUTANG. */
  piutang: number;
  bayar: number;
  /** Sisa piutang faktur, sudah dikurangi return potong piutang. */
  sisa: number;
  items: ItemFakturPiutang[];
}

export interface BarisPiutang {
  _id: string;
  sumber: "pelanggan" | "cabang";
  kode: string;
  nama: string;
  alamat: string;
  totPiutang: number;
  totBayar: number;
  totSisa: number;
  /** Hanya terisi bila detail=1. */
  faktur?: FakturPiutang[];
}

interface FakturDb {
  _id: unknown;
  refNo: string;
  tanggal: Date;
  jatuhTempo: Date | null;
  pelangganId: string;
  spg: string;
  piutang: number;
  lunasPiutang: number;
  items: IItemJual[];
}

/**
 * Faktur belum lunas per pembeli. Return "potong piutang" hanya mengurangi
 * `saldoPiutang` master, tidak mengubah `piutang` di faktur, jadi dikurangkan di sini.
 */
async function ambilFaktur(pembeliIds: string[]): Promise<Map<string, FakturPiutang[]>> {
  const hasil = new Map<string, FakturPiutang[]>();
  if (!pembeliIds.length) return hasil;

  const fakturDb = await TransaksiJual.find({
    pelangganId: { $in: pembeliIds },
    pembayaran: { $ne: "Cash" },
    piutang: { $gt: 0 },
  })
    .select("refNo tanggal jatuhTempo pelangganId spg piutang lunasPiutang items")
    .sort({ tanggal: 1, refNo: 1 })
    .lean<FakturDb[]>();

  const fakturIds = fakturDb.map((f) => String(f._id));
  const barangIds = [...new Set(fakturDb.flatMap((f) => f.items.map((it) => it.barangId)))]
    .filter((id) => isValidObjectId(id));
  const [potongan, barang] = await Promise.all([
    ReturnPenjualan.aggregate<{ _id: string; total: number }>([
      { $match: { "items.fakturId": { $in: fakturIds } } },
      { $unwind: "$items" },
      { $match: { "items.fakturId": { $in: fakturIds }, "items.tipe": "potong_piutang" } },
      { $group: { _id: "$items.fakturId", total: { $sum: "$items.subtotal" } } },
    ]),
    // Item faktur tidak menyimpan kode, jadi diambil dari master barang.
    Barang.find({ _id: { $in: barangIds } }).select("_id kode").lean(),
  ]);
  const potonganById = new Map(potongan.map((p) => [p._id, p.total || 0]));
  const kodeById = new Map(barang.map((b) => [String(b._id), b.kode]));

  for (const f of fakturDb) {
    const sisa = f.piutang - (potonganById.get(String(f._id)) ?? 0);
    if (sisa <= 0) continue;
    const bayar = f.lunasPiutang || 0;
    const daftar = hasil.get(f.pelangganId) ?? [];
    daftar.push({
      refNo: f.refNo,
      tanggal: f.tanggal.toISOString(),
      jatuhTempo: f.jatuhTempo ? f.jatuhTempo.toISOString() : null,
      sales: f.spg || "",
      piutang: sisa + bayar,
      bayar,
      sisa,
      items: f.items
        .filter((it) => it.namaBarang)
        .map((it) => ({
          kodeBarang: kodeById.get(it.barangId) ?? "",
          namaBarang: it.namaBarang,
          satuan: it.satuan || "",
          qty: it.qty || 0,
          harga: it.harga || 0,
          total: it.subtotal || 0,
        })),
    });
    hasil.set(f.pelangganId, daftar);
  }
  return hasil;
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
    const detail = request.nextUrl.searchParams.get("detail") === "1";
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
    const [bayar, fakturById] = await Promise.all([
      ids.length
        ? TerimaPiutang.aggregate<{ _id: string; total: number }>([
            { $match: { pelangganId: { $in: ids } } },
            { $group: { _id: "$pelangganId", total: { $sum: "$totalTerima" } } },
          ])
        : [],
      detail ? ambilFaktur(ids) : null,
    ]);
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
          ...(fakturById ? { faktur: fakturById.get(p._id) ?? [] } : {}),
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
