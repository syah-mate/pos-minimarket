import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import TransaksiBeli, { hutangSupplierTercatat } from '@/models/TransaksiBeli';
import Barang from '@/models/Barang';
import Supplier from '@/models/Supplier';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { cekRefNoEdit } from '@/lib/simpanTransaksi';
import { hitungBayar } from '@/lib/pembayaran';

export async function GET(
  _: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { id } = await params;
  const doc = await TransaksiBeli.findById(id).lean();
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
  const old = await TransaksiBeli.findById(id);
  if (!old) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await req.json();
  delete body.operator; // operator tetap pembuat transaksi
  const { items = [], updateHargaJual, supplierId, pembayaran, grandTotal, kasId } = body;

  // Validasi bayar SEBELUM stok/hutang/kas lama di-revert.
  const hasilBayar = hitungBayar(pembayaran, grandTotal, body.bayar);
  if (!hasilBayar.ok) return NextResponse.json({ error: hasilBayar.error }, { status: 400 });
  const { bayar, kembalian } = hasilBayar;
  const errorRefNo = await cekRefNoEdit(TransaksiBeli, id, body.refNo);
  if (errorRefNo) return NextResponse.json({ error: errorRefNo }, { status: 409 });

  // Revert stok dari items lama
  for (const item of old.items) {
    if (!item.barangId) continue;
    const stokKurang = item.satuanType === 'beli' ? item.qty * (item.isi || 1) : item.qty;
    await Barang.findByIdAndUpdate(item.barangId, { $inc: { stok: -stokKurang } });
  }

  // Revert saldo hutang lama
  const hutangLama = hutangSupplierTercatat(old);
  if (old.supplierId && hutangLama > 0) {
    await Supplier.findByIdAndUpdate(old.supplierId, { $inc: { saldoHutang: -hutangLama } });
  }

  // Revert kas lama (hanya nominal yang memang pernah dibukukan ke kas)
  if (old.kasId && old.kasMutasi > 0) {
    await Kas.findByIdAndUpdate(old.kasId, { $inc: { saldo: old.kasMutasi } });
  }

  const lunas = pembayaran === 'Cash' ? grandTotal : 0;
  const hutang = pembayaran !== 'Cash' ? grandTotal : 0;
  const kasMutasi = pembayaran === 'Cash' && kasId && grandTotal > 0 ? grandTotal : 0;
  const hutangMutasi = pembayaran !== 'Cash' && supplierId && grandTotal > 0 ? grandTotal : 0;

  const updated = await TransaksiBeli.findByIdAndUpdate(
    id,
    { ...body, lunas, hutang, kasMutasi, hutangMutasi, bayar, kembalian },
    { new: true, runValidators: true }
  );

  // Apply kas baru
  if (kasMutasi > 0) {
    await Kas.findByIdAndUpdate(kasId, { $inc: { saldo: -kasMutasi } });
  }

  // Apply stok baru
  for (const item of items) {
    if (!item.barangId) continue;
    const stokTambah = item.satuanType === 'beli' ? item.qty * (item.isi || 1) : item.qty;
    const updateOps: Record<string, unknown> = { $inc: { stok: stokTambah } };
    const hargaSet: Record<string, number> = {};
    // Update harga beli per-pcs ke master barang, dirata-rata sederhana
    // antara harga beli lama dan harga beli pembelian ini (tidak tergantung stok)
    const hrgBeliPcs = item.satuanType === 'beli' && item.isi > 1
      ? Math.round(item.hrgBeli / item.isi)
      : item.hrgBeli;
    if (hrgBeliPcs > 0) {
      const barangLama = await Barang.findById(item.barangId);
      const hargaBeliLama = barangLama?.hargaBeli || 0;
      hargaSet.hargaBeli = hargaBeliLama > 0
        ? Math.round((hargaBeliLama + hrgBeliPcs) / 2)
        : hrgBeliPcs;
    }
    if (updateHargaJual) {
      if (item.hgaToko > 0)   hargaSet.hargaJualToko   = item.hgaToko;
      if (item.hrgPartai > 0) hargaSet.hargaJualPartai = item.hrgPartai;
      if (item.hrgCabang > 0) hargaSet.hargaJualCabang = item.hrgCabang;
    }
    if (Object.keys(hargaSet).length > 0) updateOps.$set = hargaSet;
    await Barang.findByIdAndUpdate(item.barangId, updateOps);
  }

  // Apply saldo hutang baru
  if (hutangMutasi > 0) {
    await Supplier.findByIdAndUpdate(supplierId, { $inc: { saldoHutang: hutangMutasi } });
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
  const doc = await TransaksiBeli.findById(id);
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Revert stok barang
  for (const item of doc.items) {
    if (!item.barangId) continue;
    const stokKurang =
      item.satuanType === 'beli'
        ? item.qty * (item.isi || 1)
        : item.qty;
    await Barang.findByIdAndUpdate(item.barangId, { $inc: { stok: -stokKurang } });
  }

  // Revert saldo hutang supplier
  const hutangTercatat = hutangSupplierTercatat(doc);
  if (doc.supplierId && hutangTercatat > 0) {
    await Supplier.findByIdAndUpdate(doc.supplierId, {
      $inc: { saldoHutang: -hutangTercatat },
    });
  }
  // Revert kas
  if (doc.kasId && doc.kasMutasi > 0) {
    await Kas.findByIdAndUpdate(doc.kasId, { $inc: { saldo: doc.kasMutasi } });
  }

  await TransaksiBeli.findByIdAndDelete(id);
  return NextResponse.json({ success: true });
}
