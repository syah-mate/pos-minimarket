import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import TransaksiJual from '@/models/TransaksiJual';
import Barang from '@/models/Barang';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { cekRefNoEdit } from '@/lib/simpanTransaksi';
import { stokQty } from '@/lib/satuan';
import { hitungBayar } from '@/lib/pembayaran';
import { ubahSaldoPiutang } from '@/lib/saldoPiutang';

export async function GET(
  _: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  const doc = await TransaksiJual.findById(id).lean();
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(doc);
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  const old = await TransaksiJual.findById(id);
  if (!old) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await req.json();
  const { items = [], pembayaran, grandTotal, pelangganId, kasId } = body;

  // Validasi bayar SEBELUM stok/piutang/kas lama di-revert.
  const hasilBayar = hitungBayar(pembayaran, grandTotal, body.bayar);
  if (!hasilBayar.ok) return NextResponse.json({ error: hasilBayar.error }, { status: 400 });
  const { bayar, kembalian } = hasilBayar;
  const errorRefNo = await cekRefNoEdit(TransaksiJual, id, body.refNo);
  if (errorRefNo) return NextResponse.json({ error: errorRefNo }, { status: 409 });

  // Revert stok lama
  for (const item of old.items) {
    if (!item.barangId || !item.qty) continue;
    await Barang.findByIdAndUpdate(item.barangId, { $inc: { stok: stokQty(item) } });
  }
  // Revert piutang lama
  if (old.pembayaran !== 'Cash' && old.pelangganId && old.grandTotal > 0) {
    await ubahSaldoPiutang(old.pelangganId, -old.grandTotal);
  }

  // Revert kas lama (hanya nominal yang memang pernah dibukukan ke kas)
  if (old.kasId && old.kasMutasi > 0) {
    await Kas.findByIdAndUpdate(old.kasId, { $inc: { saldo: -old.kasMutasi } });
  }

  const piutang = pembayaran !== 'Cash' ? grandTotal : 0;
  const kasMutasi = pembayaran === 'Cash' && kasId && grandTotal > 0 ? grandTotal : 0;
  const updated = await TransaksiJual.findByIdAndUpdate(
    id, { ...body, piutang, kasMutasi, bayar, kembalian }, { new: true, runValidators: true }
  );

  // Apply kas baru
  if (kasMutasi > 0) {
    await Kas.findByIdAndUpdate(kasId, { $inc: { saldo: kasMutasi } });
  }

  // Apply stok baru
  for (const item of items) {
    if (!item.barangId || !item.qty) continue;
    await Barang.findByIdAndUpdate(item.barangId, { $inc: { stok: -stokQty(item) } });
  }
  // Apply piutang baru
  if (pembayaran !== 'Cash' && pelangganId && grandTotal > 0) {
    await ubahSaldoPiutang(pelangganId, grandTotal);
  }

  return NextResponse.json(updated);
}

export async function DELETE(
  _: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  const doc = await TransaksiJual.findById(id);
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Revert stok
  for (const item of doc.items) {
    if (!item.barangId || !item.qty) continue;
    await Barang.findByIdAndUpdate(item.barangId, { $inc: { stok: stokQty(item) } });
  }
  // Revert piutang
  if (doc.pembayaran !== 'Cash' && doc.pelangganId && doc.grandTotal > 0) {
    await ubahSaldoPiutang(doc.pelangganId, -doc.grandTotal);
  }
  // Revert kas
  if (doc.kasId && doc.kasMutasi > 0) {
    await Kas.findByIdAndUpdate(doc.kasId, { $inc: { saldo: -doc.kasMutasi } });
  }

  await TransaksiJual.findByIdAndDelete(id);
  return NextResponse.json({ success: true });
}
