import { NextRequest, NextResponse } from "next/server";
import type { PipelineStage } from "mongoose";
import connectDB from "@/lib/db";
import KoreksiStok from "@/models/KoreksiStok";
import Barang from "@/models/Barang";
import { requireRole } from "@/lib/authz";

/**
 * Baris item koreksi stok untuk laporan Koreksi Stok & Stok Opname, dalam SATU
 * request: item dipecah per baris dan dilengkapi data master barang (kode,
 * kategori, HPP, harga jual toko) lewat agregasi — tanpa mengunduh seluruh
 * master barang ke browser.
 *
 * Query:
 * - tglDari / tglSampai (yyyy-mm-dd) — rentang `tanggal` koreksi. Pemanggil
 *   melebarkan rentang sehari di kedua sisi lalu menyaring ulang memakai
 *   tanggal lokal, sama seperti laporan penjualan.
 * - kategori — kategori barang; kosong = semua.
 */

export interface BarisKoreksi {
  tanggal: string;
  refNo: string;
  barangId: string;
  kode: string;
  nama: string;
  kategori: string;
  satuan: string;
  stokLalu: number;
  stokKini: number;
  selisih: number;
  hpp: number;
  hargaJual: number;
}

export async function GET(request: NextRequest) {
  const auth = await requireRole(["admin", "kasir"]);
  if (!auth.ok) return auth.response;

  try {
    await connectDB();
    const sp = request.nextUrl.searchParams;
    const tglDari = sp.get("tglDari") ?? "";
    const tglSampai = sp.get("tglSampai") ?? "";
    const kategori = (sp.get("kategori") ?? "").trim();

    const range: Record<string, Date> = {};
    if (tglDari) range.$gte = new Date(tglDari);
    if (tglSampai) range.$lte = new Date(`${tglSampai}T23:59:59.999Z`);

    const pipeline: PipelineStage[] = [
      ...(Object.keys(range).length ? [{ $match: { tanggal: range } }] : []),
      { $project: { refNo: 1, tanggal: 1, items: 1 } },
      { $unwind: "$items" },
      {
        $addFields: {
          // barangId disimpan sebagai string; id rusak → null (bukan error).
          _bid: { $convert: { input: "$items.barangId", to: "objectId", onError: null, onNull: null } },
        },
      },
      {
        $lookup: {
          from: Barang.collection.name,
          let: { bid: "$_bid" },
          pipeline: [
            { $match: { $expr: { $eq: ["$_id", "$$bid"] } } },
            { $project: { kode: 1, nama: 1, kategori: 1, hargaBeli: 1, hargaJualToko: 1 } },
          ],
          as: "_b",
        },
      },
      { $unwind: { path: "$_b", preserveNullAndEmptyArrays: true } },
      ...(kategori ? [{ $match: { "_b.kategori": kategori } }] : []),
      {
        $project: {
          _id: 0,
          tanggal: 1,
          refNo: 1,
          barangId: "$items.barangId",
          kode: { $ifNull: ["$_b.kode", ""] },
          // Nama master terkini; fallback ke nama yang tersimpan di koreksi.
          nama: { $ifNull: ["$_b.nama", "$items.namaBarang"] },
          kategori: { $ifNull: ["$_b.kategori", ""] },
          satuan: { $ifNull: ["$items.satuan", ""] },
          stokLalu: { $ifNull: ["$items.stokLalu", 0] },
          stokKini: { $ifNull: ["$items.stokKini", 0] },
          selisih: { $ifNull: ["$items.selisih", 0] },
          hpp: { $ifNull: ["$_b.hargaBeli", 0] },
          hargaJual: { $ifNull: ["$_b.hargaJualToko", 0] },
        },
      },
      { $sort: { tanggal: 1, refNo: 1 } },
    ];

    const data = await KoreksiStok.aggregate<BarisKoreksi>(pipeline).allowDiskUse(true);
    return NextResponse.json({ data });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal memuat laporan koreksi stok";
    return NextResponse.json({ message: msg }, { status: 500 });
  }
}
