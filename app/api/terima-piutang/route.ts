import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import TerimaPiutang from '@/models/TerimaPiutang';
import TransaksiJual from '@/models/TransaksiJual';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { ubahSaldoPiutang } from '@/lib/saldoPiutang';
import { parsePaging, pagedJson } from '@/lib/paging';

const KODE_REF = 'R33';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(TerimaPiutang, KODE_REF, date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const filter: Record<string, unknown> = {};
  if (q) {
    filter.$or = [
      { refNo:          { $regex: q, $options: 'i' } },
      { pelangganNama:  { $regex: q, $options: 'i' } },
      { pelangganKode:  { $regex: q, $options: 'i' } },
      { keterangan:     { $regex: q, $options: 'i' } },
    ];
  }
  return pagedJson(TerimaPiutang, filter, parsePaging(searchParams), {
    sort: { tanggal: -1, createdAt: -1 },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  const { tanggal, pelangganId, kasId, items = [], totalTerima, operator, ...rest } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  return simpanTransaksiBaru(TerimaPiutang, KODE_REF, tanggalDate, body, async (meta, session) => {
    const [doc] = await TerimaPiutang.create([{
      ...rest, ...meta, tanggal: tanggalDate, pelangganId, kasId, items, totalTerima, operator,
    }], { session });

    // Update each TransaksiJual item
    for (const item of items) {
      if (!item.angsuran || item.angsuran <= 0) continue;
      const jual = await TransaksiJual.findById(item.transaksiJualId).session(session);
      if (!jual) continue;
      jual.lunasPiutang = (jual.lunasPiutang || 0) + item.angsuran;
      jual.piutang = Math.max(0, (jual.piutang || 0) - item.angsuran);
      if (jual.piutang <= 0) {
        jual.piutangLunasTanggal = tanggalDate;
        jual.piutangLunasOperator = operator || '';
      }
      await jual.save({ session });
    }

    // Decrease saldoPiutang pelanggan/cabang
    if (pelangganId && totalTerima > 0) {
      await ubahSaldoPiutang(pelangganId, -totalTerima, session);
    }

    // Increase kas saldo (money comes in)
    if (kasId && totalTerima > 0) {
      await Kas.findByIdAndUpdate(
        kasId,
        { $inc: { saldo: totalTerima } },
        { session }
      );
    }

    return doc;
  });
}
