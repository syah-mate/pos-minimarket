import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Barang from "@/models/Barang";
import TransaksiJual from "@/models/TransaksiJual";
import KoreksiStok from "@/models/KoreksiStok";
import { requireRole } from "@/lib/authz";

/**
 * Data mentah laporan laba rugi dalam SATU request.
 *
 * Sebelumnya halaman mengunduh SELURUH master barang (berurutan per 200 baris),
 * lalu transaksi jual per 100, lalu SELURUH riwayat koreksi stok tanpa filter
 * tanggal. Di sini:
 *   - jual & koreksi difilter tanggal di server (index `tanggal`)
 *   - hanya field item yang dipakai laporan yang dikirim
 *   - master barang hanya untuk barang yang muncul di periode itu
 *
 * Query:
 *   dari, sampai  ISO instant; batas hari lokal dihitung client → [dari, sampai)
 *   koreksi=1     ikutkan koreksi stok (hanya admin; kasir dapat koreksiDitolak)
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(["admin", "kasir"]);
  if (!auth.ok) return auth.response;

  try {
    await connectDB();
    const sp = request.nextUrl.searchParams;
    const dari = sp.get("dari") ? new Date(sp.get("dari")!) : null;
    const sampai = sp.get("sampai") ? new Date(sp.get("sampai")!) : null;
    if ((dari && isNaN(dari.getTime())) || (sampai && isNaN(sampai.getTime()))) {
      return NextResponse.json({ message: "Tanggal tidak valid" }, { status: 400 });
    }

    const tanggal: Record<string, Date> = {};
    if (dari) tanggal.$gte = dari;
    if (sampai) tanggal.$lt = sampai;
    const filter = Object.keys(tanggal).length ? { tanggal } : {};

    const mauKoreksi = sp.get("koreksi") === "1";
    const bolehKoreksi = auth.session.role === "admin";

    const [jual, koreksi] = await Promise.all([
      TransaksiJual.find(filter)
        .select("refNo tanggal items.barangId items.namaBarang items.qty items.isi items.discRp items.subtotal")
        .lean(),
      mauKoreksi && bolehKoreksi
        ? KoreksiStok.find(filter)
            .select("refNo tanggal items.barangId items.namaBarang items.selisih")
            .lean()
        : Promise.resolve([]),
    ]);

    // Master barang hanya untuk id yang dipakai di periode ini.
    const ids = new Set<string>();
    for (const t of jual) for (const it of t.items || []) if (it.barangId) ids.add(it.barangId);
    for (const k of koreksi) for (const it of k.items || []) if (it.barangId) ids.add(it.barangId);
    const objectIds = [...ids].filter((id) => mongoose.isValidObjectId(id));
    const barang = objectIds.length
      ? await Barang.find({ _id: { $in: objectIds } }).select("_id kode nama kategori hargaBeli").lean()
      : [];

    return NextResponse.json({
      jual,
      koreksi,
      barang,
      koreksiDitolak: mauKoreksi && !bolehKoreksi,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal memuat laporan laba rugi";
    return NextResponse.json({ message: msg }, { status: 500 });
  }
}
