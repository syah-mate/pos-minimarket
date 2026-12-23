import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import MutasiKas from '@/models/MutasiKas';
import { requireRole } from '@/lib/authz';
import { parsePaging, pagedJson } from '@/lib/paging';
import { parseInput, generateRefNo, pindahkanSaldo, errorStatus } from '@/lib/mutasiKas';

const MAX_RETRY_REFNO = 3;

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = req.nextUrl;

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const refNo = await generateRefNo(dateStr ? new Date(dateStr) : new Date());
    return NextResponse.json({ refNo });
  }

  const q = (searchParams.get('q') ?? '').trim();
  const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const filter = q
    ? {
        $or: [
          { refNo: rx },
          { kasDariNama: rx },
          { kasKeNama: rx },
          { keterangan: rx },
          { operator: rx },
        ],
      }
    : {};

  return pagedJson(MutasiKas, filter, parsePaging(searchParams), {
    sort: { tanggal: -1, createdAt: -1 },
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();

  let input;
  try {
    input = parseInput(await req.json());
  } catch (err) {
    const { message, status } = errorStatus(err);
    return NextResponse.json({ error: message }, { status });
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < MAX_RETRY_REFNO; attempt++) {
    const mongoSession = await mongoose.startSession();
    try {
      const result = await mongoSession.withTransaction(async (session) => {
        // Nomor dibuat di server (bukan dari klien) supaya tidak bentrok.
        const refNo = await generateRefNo(input.tanggal, session);
        const kas = await pindahkanSaldo(input, session);
        const [doc] = await MutasiKas.create(
          [{
            ...input,
            ...kas,
            refNo,
            operator: auth.session.name,
            userId: auth.session.userId,
          }],
          { session }
        );
        return doc;
      });
      return NextResponse.json(result, { status: 201 });
    } catch (err: unknown) {
      lastError = err;
      const mongoErr = err as { code?: number; keyPattern?: Record<string, unknown> };
      if (mongoErr?.code === 11000 && mongoErr.keyPattern && 'refNo' in mongoErr.keyPattern) {
        if (attempt < MAX_RETRY_REFNO - 1) continue;
      }
      const { message, status } = errorStatus(err);
      return NextResponse.json({ error: message }, { status });
    } finally {
      await mongoSession.endSession();
    }
  }

  const { message, status } = errorStatus(lastError);
  return NextResponse.json({ error: message }, { status });
}
