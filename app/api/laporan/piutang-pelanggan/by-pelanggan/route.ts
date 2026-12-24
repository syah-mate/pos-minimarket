import { NextRequest, NextResponse } from "next/server";
import { isValidObjectId } from "mongoose";
import connectDB from "@/lib/db";
import Pelanggan from "@/models/Pelanggan";
import Cabang from "@/models/Cabang";
import TransaksiJual from "@/models/TransaksiJual";
import ReturnPenjualan from "@/models/ReturnPenjualan";
import { requireRole } from "@/lib/authz";

/**
 * Laporan penagihan piutang per pelanggan/cabang, dirinci per faktur yang belum lunas.
 *
 * Jumlah = sisa piutang faktur - return "potong piutang" atas faktur itu. Return
 * hanya mengurangi `saldoPiutang` master, tidak mengubah `piutang` di faktur,
 * jadi harus dikurangkan di sini supaya pelanggan tidak ditagih berlebih.
 *
 * Query: pelangganId (id pelanggan/cabang, boleh beberapa dipisah koma) — kosong = semua.
 */

export interface FakturPiutang {
  refNo: string;
  tanggal: string;
  jatuhTempo: string | null;
  totalQty: number;
  jumlah: number;
}

export interface TagihanPelanggan {
  _id: string;
  sumber: "pelanggan" | "cabang";
  kode: string;
  nama: string;
  faktur: FakturPiutang[];
  total: number;
}

interface FakturDb {
  _id: unknown;
  refNo: string;
  tanggal: Date;
  jatuhTempo: Date | null;
  pelangganId: string;
  pelangganKode: string;
  pelangganNama: string;
  piutang: number;
  totalQty: number;
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(["admin", "kasir"]);
  if (!auth.ok) return auth.response;

  try {
    await connectDB();
    const pelangganIds = (request.nextUrl.searchParams.get("pelangganId") ?? "")
      .split(",").map((id) => id.trim()).filter(Boolean);
    if (!pelangganIds.every((id) => isValidObjectId(id))) {
      return NextResponse.json({ message: "pelangganId tidak valid" }, { status: 400 });
    }

    const fakturDb = await TransaksiJual.aggregate<FakturDb>([
      {
        $match: {
          pembayaran: { $ne: "Cash" },
          piutang: { $gt: 0 },
          ...(pelangganIds.length ? { pelangganId: { $in: pelangganIds } } : {}),
        },
      },
      {
        $project: {
          refNo: 1, tanggal: 1, jatuhTempo: 1, piutang: 1,
          pelangganId: 1, pelangganKode: 1, pelangganNama: 1,
          totalQty: { $sum: "$items.qty" },
        },
      },
      { $sort: { refNo: 1 } },
    ]);

    const fakturIds = fakturDb.map((f) => String(f._id));
    const pembeliIds = [...new Set(fakturDb.map((f) => f.pelangganId))].filter((id) => isValidObjectId(id));
    const [potongan, pelanggan, cabang] = await Promise.all([
      ReturnPenjualan.aggregate<{ _id: string; total: number }>([
        { $match: { "items.fakturId": { $in: fakturIds } } },
        { $unwind: "$items" },
        { $match: { "items.fakturId": { $in: fakturIds }, "items.tipe": "potong_piutang" } },
        { $group: { _id: "$items.fakturId", total: { $sum: "$items.subtotal" } } },
      ]),
      Pelanggan.find({ _id: { $in: pembeliIds } }).select("_id kode nama").lean(),
      Cabang.find({ _id: { $in: pembeliIds } }).select("_id kodeCabang namaCabang").lean(),
    ]);
    const potonganById = new Map(potongan.map((p) => [p._id, p.total || 0]));
    const master = new Map<string, Pick<TagihanPelanggan, "sumber" | "kode" | "nama">>([
      ...pelanggan.map((p) => [String(p._id), { sumber: "pelanggan", kode: p.kode, nama: p.nama }] as const),
      ...cabang.map((c) => [String(c._id), { sumber: "cabang", kode: c.kodeCabang, nama: c.namaCabang }] as const),
    ]);

    const tagihan = new Map<string, TagihanPelanggan>();
    for (const f of fakturDb) {
      const jumlah = f.piutang - (potonganById.get(String(f._id)) ?? 0);
      if (jumlah <= 0) continue;

      // Pembeli yang sudah dihapus dari master tetap ditagih memakai data di faktur.
      const key = f.pelangganId || `${f.pelangganKode}|${f.pelangganNama}`;
      let t = tagihan.get(key);
      if (!t) {
        const m = master.get(f.pelangganId);
        t = {
          _id: key,
          sumber: m?.sumber ?? "pelanggan",
          kode: (m?.kode ?? f.pelangganKode) || "",
          nama: (m?.nama ?? f.pelangganNama) || "",
          faktur: [],
          total: 0,
        };
        tagihan.set(key, t);
      }
      t.faktur.push({
        refNo: f.refNo,
        tanggal: f.tanggal.toISOString(),
        jatuhTempo: f.jatuhTempo ? f.jatuhTempo.toISOString() : null,
        totalQty: f.totalQty,
        jumlah,
      });
      t.total += jumlah;
    }

    // Urut kode apa adanya, sama dengan laporan rekap piutang.
    const data = [...tagihan.values()].sort((a, b) => (a.kode < b.kode ? -1 : a.kode > b.kode ? 1 : 0));
    return NextResponse.json({ data });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal memuat laporan piutang by pelanggan";
    return NextResponse.json({ message: msg }, { status: 500 });
  }
}
