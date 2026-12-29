import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import ReturnPembelian from '@/models/ReturnPembelian';
import Barang from '@/models/Barang';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { parsePaging, pagedJson } from '@/lib/paging';

const KODE_REF = 'R22';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(ReturnPembelian, KODE_REF, date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const belumKembali = searchParams.get('belumKembali') === '1';
  const barangId = searchParams.get('barangId') ?? '';
  const refBeli = searchParams.get('refBeli') ?? '';
  const supplierIdFilter = searchParams.get('supplierId') ?? '';
  const filter: Record<string, unknown> = {};
  if (belumKembali) filter.sudahKembali = false;
  if (barangId) filter.barangId = barangId;
  if (refBeli) filter.refBeli = refBeli;
  if (supplierIdFilter) filter.supplierId = supplierIdFilter;
  if (q) {
    filter.$or = [
      { refNo:      { $regex: q, $options: 'i' } },
      { namaBarang: { $regex: q, $options: 'i' } },
      { refBeli:    { $regex: q, $options: 'i' } },
    ];
  }
  return pagedJson(ReturnPembelian, filter, parsePaging(searchParams), {
    sort: { tanggal: -1, createdAt: -1 },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  const { barangId, qty, satuanType, isi = 1, tanggal, ...rest } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  return simpanTransaksiBaru(ReturnPembelian, KODE_REF, tanggalDate, body, async (meta, session) => {
    // Validate stock: return pembelian mengurangi stok
    if (barangId && qty > 0) {
      const dec = satuanType === 'beli' ? qty * (isi || 1) : qty;
      const barang = await Barang.findById(barangId).session(session);
      if (!barang) throw new Error(`Barang dengan ID ${barangId} tidak ditemukan`);
      if (barang.stok < dec) {
        throw new Error(
          `Stok ${barang.nama} tidak cukup (tersisa ${barang.stok}, dibutuhkan ${dec})`
        );
      }
    }

    const [doc] = await ReturnPembelian.create([{
      ...rest, ...meta, tanggal: tanggalDate, barangId, qty, satuanType, isi,
    }], { session });

    // Kurangi stok
    if (barangId && qty > 0) {
      const dec = satuanType === 'beli' ? qty * (isi || 1) : qty;
      await Barang.findByIdAndUpdate(barangId, { $inc: { stok: -dec } }, { session });
    }

    return doc;
  });
}
