import { NextRequest, NextResponse } from 'next/server';
import mongoose, { isValidObjectId } from 'mongoose';
import connectDB from '@/lib/db';
import MutasiKas from '@/models/MutasiKas';
import { requireRole } from '@/lib/authz';
import { parseInput, pindahkanSaldo, batalkanSaldo, errorStatus, MutasiError } from '@/lib/mutasiKas';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const doc = await MutasiKas.findById(id).lean();
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(doc);
}

/**
 * Edit: dalam satu transaksi, saldo mutasi lama dibalik lalu mutasi baru
 * diterapkan. Kalau saldo kas asal baru tidak cukup, semuanya dibatalkan.
 */
export async function PUT(req: NextRequest, { params }: Params) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const mongoSession = await mongoose.startSession();
  try {
    const input = parseInput(await req.json());
    const updated = await mongoSession.withTransaction(async (session) => {
      const old = await MutasiKas.findById(id).session(session);
      if (!old) throw new MutasiError('Data mutasi kas tidak ditemukan.');

      await batalkanSaldo(old, session);
      const kas = await pindahkanSaldo(input, session);

      // refNo, operator pembuat, dan userId tidak berubah saat edit.
      old.set({ ...input, ...kas });
      await old.save({ session });
      return old;
    });
    return NextResponse.json(updated);
  } catch (err: unknown) {
    const { message, status } = errorStatus(err);
    return NextResponse.json({ error: message }, { status });
  } finally {
    await mongoSession.endSession();
  }
}

/** Hapus: saldo dikembalikan (kas asal +jumlah, kas tujuan -jumlah). */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  if (!isValidObjectId(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const mongoSession = await mongoose.startSession();
  try {
    await mongoSession.withTransaction(async (session) => {
      const doc = await MutasiKas.findById(id).session(session);
      if (!doc) throw new MutasiError('Data mutasi kas tidak ditemukan.');
      await batalkanSaldo(doc, session);
      await doc.deleteOne({ session });
    });
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const { message, status } = errorStatus(err);
    return NextResponse.json({ error: message }, { status });
  } finally {
    await mongoSession.endSession();
  }
}
