import { NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Barang from "@/models/Barang";
import { requireRole } from "@/lib/authz";

/**
 * Daftar kategori yang benar-benar dipakai barang — untuk dropdown filter
 * laporan. `distinct` memakai index `kategori`, jadi jauh lebih ringan daripada
 * mengunduh seluruh master barang hanya untuk membaca kolom ini.
 */
export async function GET() {
  const auth = await requireRole(["admin", "kasir"]);
  if (!auth.ok) return auth.response;

  try {
    await connectDB();
    const raw = (await Barang.distinct("kategori")) as unknown[];
    const data = Array.from(
      new Set(raw.map((k) => String(k ?? "").trim()).filter(Boolean))
    ).sort();
    return NextResponse.json({ data });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal memuat kategori";
    return NextResponse.json({ message: msg }, { status: 500 });
  }
}
