import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import KoreksiStok from "@/models/KoreksiStok";
import { requireRole } from "@/lib/authz";
import {
  alasanTidakBisaEdit, kembalikanSelisih, KoreksiDitolakError, terapkanKoreksi,
} from "@/lib/koreksiStok";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: Params) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  const doc = await KoreksiStok.findById(id).lean();
  if (!doc) return NextResponse.json({ message: "Not found" }, { status: 404 });
  // Dipakai halaman untuk menolak edit sejak awal; PUT tetap memeriksa ulang.
  return NextResponse.json({ ...doc, alasanTidakBisaEdit: await alasanTidakBisaEdit(doc) });
}

function gagal(error: unknown, pesan: string) {
  const msg = error instanceof Error ? error.message : pesan;
  return NextResponse.json({ message: msg }, { status: error instanceof KoreksiDitolakError ? 409 : 400 });
}

export async function PUT(request: NextRequest, { params }: Params) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  let mongoSession: mongoose.ClientSession | null = null;
  try {
    await connectDB();
    const { id } = await params;
    const { tanggal, jenisTransaksi, items } = await request.json();
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ message: "Minimal 1 item barang harus diisi." }, { status: 400 });
    }

    mongoSession = await mongoose.startSession();
    const updated = await mongoSession.withTransaction(async (session) => {
      const doc = await KoreksiStok.findById(id).session(session);
      if (!doc) return null;
      const alasan = await alasanTidakBisaEdit(doc, session);
      if (alasan) throw new KoreksiDitolakError(alasan);

      // Batalkan koreksi lama lalu terapkan yang baru: barang yang dikeluarkan dari
      // koreksi kembali ke stok semula, dan stok lalu barang lain tetap seperti awal.
      await kembalikanSelisih(doc.items, session, { bolehMinus: true });
      const itemsBaru = await terapkanKoreksi(items, session);
      doc.set({ tanggal, jenisTransaksi, items: itemsBaru });
      return doc.save({ session });
    });
    if (!updated) return NextResponse.json({ message: "Data tidak ditemukan" }, { status: 404 });
    return NextResponse.json(updated);
  } catch (error: unknown) {
    return gagal(error, "Gagal mengupdate data");
  } finally {
    await mongoSession?.endSession();
  }
}

/** Hapus koreksi sekaligus mengembalikan selisih stok barangnya. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  let mongoSession: mongoose.ClientSession | null = null;
  try {
    await connectDB();
    const { id } = await params;
    mongoSession = await mongoose.startSession();
    const deleted = await mongoSession.withTransaction(async (session) => {
      const doc = await KoreksiStok.findByIdAndDelete(id, { session });
      if (doc) await kembalikanSelisih(doc.items, session);
      return doc;
    });
    if (!deleted) return NextResponse.json({ message: "Data tidak ditemukan" }, { status: 404 });
    return NextResponse.json({ message: "Berhasil dihapus" });
  } catch (error: unknown) {
    return gagal(error, "Gagal menghapus data");
  } finally {
    await mongoSession?.endSession();
  }
}
