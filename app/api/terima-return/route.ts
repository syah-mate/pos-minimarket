import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import TerimaReturn from '@/models/TerimaReturn';
import Barang from '@/models/Barang';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { parsePaging, pagedJson } from '@/lib/paging';

const KODE_REF = 'R23';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(TerimaReturn, KODE_REF, date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const filter: Record<string, unknown> = {};
  if (q) {
    filter.$or = [
      { refNo:      { $regex: q, $options: 'i' } },
      { namaBarang: { $regex: q, $options: 'i' } },
      { refReturn:  { $regex: q, $options: 'i' } },
    ];
  }
  return pagedJson(TerimaReturn, filter, parsePaging(searchParams), {
    sort: { tanggal: -1, createdAt: -1 },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  const { barangId, qttyTerima, satuanType, isi = 1, tanggal, ...rest } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  return simpanTransaksiBaru(TerimaReturn, KODE_REF, tanggalDate, body, async (meta, session) => {
    const [doc] = await TerimaReturn.create([{
      ...rest, ...meta, tanggal: tanggalDate, barangId, qttyTerima, satuanType, isi,
    }], { session });

    // Tambah stok
    if (barangId && qttyTerima > 0) {
      const inc = satuanType === 'beli' ? qttyTerima * (isi || 1) : qttyTerima;
      await Barang.findByIdAndUpdate(barangId, { $inc: { stok: inc } }, { session });
    }

    return doc;
  });
}
