import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import BayarHutang from '@/models/BayarHutang';
import TransaksiBeli from '@/models/TransaksiBeli';
import Supplier from '@/models/Supplier';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { parsePaging, pagedJson } from '@/lib/paging';

const KODE_REF = 'BH';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(BayarHutang, KODE_REF, date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const filter: Record<string, unknown> = {};
  if (q) {
    filter.$or = [
      { refNo:        { $regex: q, $options: 'i' } },
      { supplierNama: { $regex: q, $options: 'i' } },
      { keterangan:   { $regex: q, $options: 'i' } },
    ];
  }
  return pagedJson(BayarHutang, filter, parsePaging(searchParams), {
    sort: { tanggal: -1, createdAt: -1 },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  const {
    tanggal,
    supplierId,
    kasId,
    items = [],
    totalBayar,
    operator,
    ...rest
  } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  return simpanTransaksiBaru(BayarHutang, KODE_REF, tanggalDate, body, async (meta, session) => {
    const [doc] = await BayarHutang.create([{
      ...rest, ...meta, tanggal: tanggalDate, supplierId, kasId, items, totalBayar, operator,
    }], { session });

    // Update each TransaksiBeli item
    for (const item of items) {
      if (!item.angsuran || item.angsuran <= 0) continue;
      const beli = await TransaksiBeli.findById(item.transaksiBeliId).session(session);
      if (!beli) continue;
      beli.lunas = (beli.lunas || 0) + item.angsuran;
      beli.hutang = Math.max(0, (beli.hutang || 0) - item.angsuran);
      if (beli.hutang <= 0) {
        beli.lunasTanggal = tanggalDate;
        beli.lunasOperator = operator || '';
      }
      await beli.save({ session });
    }

    // Decrease supplier saldoHutang
    if (supplierId && totalBayar > 0) {
      await Supplier.findByIdAndUpdate(
        supplierId,
        { $inc: { saldoHutang: -totalBayar } },
        { session }
      );
    }

    // Decrease kas saldo
    if (kasId && totalBayar > 0) {
      await Kas.findByIdAndUpdate(
        kasId,
        { $inc: { saldo: -totalBayar } },
        { session }
      );
    }

    return doc;
  });
}
