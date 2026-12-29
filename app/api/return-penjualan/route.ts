import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import ReturnPenjualan from '@/models/ReturnPenjualan';
import Barang from '@/models/Barang';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { ubahSaldoPiutang } from '@/lib/saldoPiutang';
import { stokQty } from '@/lib/satuan';
import { parsePaging, pagedJson } from '@/lib/paging';

const KODE_REF = 'R44';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(ReturnPenjualan, KODE_REF, date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const pelangganId = searchParams.get('pelangganId') ?? '';
  const filter: Record<string, unknown> = {};
  if (pelangganId) filter.pelangganId = pelangganId;
  if (q) {
    filter.$or = [
      { refNo:         { $regex: q, $options: 'i' } },
      { pelangganNama: { $regex: q, $options: 'i' } },
      { pelangganKode: { $regex: q, $options: 'i' } },
    ];
  }
  return pagedJson(ReturnPenjualan, filter, parsePaging(searchParams), {
    sort: { tanggal: -1, createdAt: -1 },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  const { items = [], pelangganId, tanggal, totalKembaliUang = 0, totalPotongPiutang = 0, totalRtr = 0, ...rest } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  return simpanTransaksiBaru(ReturnPenjualan, KODE_REF, tanggalDate, body, async (meta, session) => {
    const [doc] = await ReturnPenjualan.create([{
      ...rest, ...meta, tanggal: tanggalDate, items,
      pelangganId: pelangganId || '',
      totalKembaliUang, totalPotongPiutang, totalRtr,
    }], { session });

    // Tambah stok barang (barang dikembalikan)
    for (const item of items) {
      if (!item.barangId || !item.qty) continue;
      await Barang.findByIdAndUpdate(
        item.barangId,
        { $inc: { stok: stokQty(item) } },
        { session }
      );
    }

    // Potong piutang pelanggan/cabang jika ada item potong_piutang
    if (pelangganId && totalPotongPiutang > 0) {
      await ubahSaldoPiutang(pelangganId, -totalPotongPiutang, session);
    }

    return doc;
  });
}
