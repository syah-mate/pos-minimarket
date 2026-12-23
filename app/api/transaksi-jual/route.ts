import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import TransaksiJual from '@/models/TransaksiJual';
import Barang from '@/models/Barang';
import Pelanggan from '@/models/Pelanggan';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { stokQty } from '@/lib/satuan';
import { isReport, REPORT_MAX_LIMIT } from '@/lib/paging';
import { escapeRegex } from '@/lib/searchTokens';
import { hitungBayar } from '@/lib/pembayaran';

/**
 * Field yang dicetak laporan penjualan (`?report=1`): union kebutuhan halaman
 * /dashboard/laporan/penjualan/*. Dokumen transaksi utuh membawa banyak field
 * yang tidak dipakai laporan (pelanggan, kas, keterangan, dll.).
 */
const REPORT_FIELDS = 'refNo tanggal jenis pembayaran operator disc';
const REPORT_ITEM_FIELDS =
  'items.barangId items.namaBarang items.qty items.harga items.discRp items.subtotal';

const MAX_RETRY_REFNO = 3;

async function generateRefNo(tanggal: Date): Promise<string> {
  const dd = String(tanggal.getDate()).padStart(2, '0');
  const mm = String(tanggal.getMonth() + 1).padStart(2, '0');
  const yy = String(tanggal.getFullYear()).slice(-2);
  const prefix = `JL-${dd}${mm}${yy}`;
  const count = await TransaksiJual.countDocuments({ refNo: { $regex: `^${prefix}` } });
  const seq = String(count + 1).padStart(3, '0');
  return `${prefix}${seq}`;
}

async function generateRefNoWithRetry(tanggal: Date): Promise<string> {
  const refNo = await generateRefNo(tanggal);
  return refNo;
}

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const pelangganId = searchParams.get('pelangganId') ?? '';
  const piutangOnly = searchParams.get('piutangOnly') === '1';
  const jenis = searchParams.get('jenis') ?? '';
  const filter: Record<string, unknown> = {};
  if (q) {
    filter.$or = [
      { refNo:           { $regex: q, $options: 'i' } },
      { pelangganNama:   { $regex: q, $options: 'i' } },
      { pelangganKode:   { $regex: q, $options: 'i' } },
      { keterangan:      { $regex: q, $options: 'i' } },
    ];
  }
  if (pelangganId) filter.pelangganId = pelangganId;
  if (jenis) filter.jenis = jenis;
  if (piutangOnly) {
    filter.pembayaran = { $ne: 'Cash' };
    filter.piutang = { $gt: 0 };
  }
  // Filter laporan: `bayar` cash = 'Cash', credit = selain 'Cash' (bertempo).
  const bayar = searchParams.get('bayar') ?? '';
  if (!piutangOnly && bayar === 'cash') filter.pembayaran = 'Cash';
  else if (!piutangOnly && bayar === 'credit') filter.pembayaran = { $ne: 'Cash' };
  // `operator` dibandingkan seperti di laporan: trim + tidak peka huruf besar.
  // 'TANPA KASIR' = operator kosong.
  const operator = (searchParams.get('operator') ?? '').trim();
  if (operator === 'TANPA KASIR') {
    // Kosong, null, tidak ada, atau spasi saja — sama seperti trim() di laporan.
    filter.operator = { $not: /\S/ };
  } else if (operator) {
    filter.operator = { $regex: `^\\s*${escapeRegex(operator)}\\s*$`, $options: 'i' };
  }

  const report = isReport(searchParams);
  const maxLimit = report ? REPORT_MAX_LIMIT : 100;
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(searchParams.get('limit') ?? '50', 10) || 50));

  // Rentang tanggal eksplisit menang. Kalau tidak ada dan user tidak sedang mencari
  // apa pun, batasi 30 hari terakhir supaya halaman kasir tidak menunggu seluruh
  // riwayat. Pencarian (q), filter pelanggan, dan daftar piutang tetap melihat
  // seluruh riwayat — piutang lama tidak boleh hilang dari layar.
  const tglDari = searchParams.get('tglDari');
  const tglSampai = searchParams.get('tglSampai');
  if (tglDari || tglSampai) {
    const range: Record<string, Date> = {};
    if (tglDari) range.$gte = new Date(tglDari);
    if (tglSampai) range.$lte = new Date(tglSampai);
    filter.tanggal = range;
  } else if (!q && !pelangganId && !piutangOnly) {
    filter.tanggal = { $gte: new Date(Date.now() - 30 * 864e5) };
  }

  // `items` hanya dipakai pemanggil yang memintanya (picker return penjualan).
  // Untuk tampilan daftar, array items yang di-embed adalah bagian terbesar dokumen.
  const includeItems = searchParams.get('includeItems') === '1';
  const select = report
    ? `${REPORT_FIELDS}${includeItems ? ` ${REPORT_ITEM_FIELDS}` : ''}`
    : includeItems ? '' : '-items';

  const [data, total] = await Promise.all([
    TransaksiJual.find(filter)
      .select(select)
      .sort({ tanggal: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    page === 1 ? TransaksiJual.countDocuments(filter) : Promise.resolve(-1),
  ]);

  return NextResponse.json({
    data,
    total,
    page,
    totalPages: total >= 0 ? Math.ceil(total / limit) : -1,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  // kasMutasi dihitung server, abaikan kiriman klien.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { items = [], pembayaran, grandTotal, pelangganId, tanggal, kasMutasi: _km, ...rest } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  // Nominal bayar & kembalian dihitung ulang di server, bukan dipercaya dari klien.
  const hasilBayar = hitungBayar(pembayaran, grandTotal, body.bayar);
  if (!hasilBayar.ok) return NextResponse.json({ error: hasilBayar.error }, { status: 400 });
  const { bayar, kembalian } = hasilBayar;

  // Retry loop for refNo collision
  let lastError: unknown = null;
  for (let attempt = 0; attempt < MAX_RETRY_REFNO; attempt++) {
    const mongoSession = await mongoose.startSession();
    try {
      const result = await mongoSession.withTransaction(async (session) => {
        // Generate unique refNo
        const refNo: string = body.refNo
          ? body.refNo
          : await generateRefNoWithRetry(tanggalDate);

        const existing = await TransaksiJual.findOne({ refNo }).session(session);
        if (existing) {
          throw { code: 11000, keyPattern: { refNo: 1 } }; // simulate duplicate to trigger retry
        }

        const isKredit = pembayaran !== 'Cash';
        const piutang = isKredit ? grandTotal : 0;
        // Penjualan Cash → uang masuk ke kas yang dipilih.
        const kasMutasi = !isKredit && rest.kasId && grandTotal > 0 ? grandTotal : 0;

        // Validate stock sebelum decrement. Kebutuhan dijumlah per barang dalam
        // satuan terkecil — satu barang bisa muncul di beberapa baris (PCS & DOS).
        const butuh = new Map<string, number>();
        for (const item of items) {
          if (!item.barangId || !item.qty) continue;
          butuh.set(item.barangId, (butuh.get(item.barangId) ?? 0) + stokQty(item));
        }
        for (const [barangId, qty] of butuh) {
          const barang = await Barang.findById(barangId).session(session);
          if (!barang) {
            throw new Error(`Barang dengan ID ${barangId} tidak ditemukan`);
          }
          if (barang.stok < qty) {
            throw new Error(
              `Stok ${barang.nama} tidak cukup (tersisa ${barang.stok}, dibutuhkan ${qty})`
            );
          }
        }

        // Create transaksi
        const [transaksi] = await TransaksiJual.create([{
          ...rest, refNo, tanggal: tanggalDate, pembayaran,
          grandTotal: grandTotal || 0, piutang, items,
          pelangganId: pelangganId || '', kasMutasi, bayar, kembalian,
        }], { session });

        // Tambah saldo kas jika Cash
        if (kasMutasi > 0) {
          await Kas.findByIdAndUpdate(rest.kasId, { $inc: { saldo: kasMutasi } }, { session });
        }

        // Kurangi stok barang
        for (const item of items) {
          if (!item.barangId || !item.qty) continue;
          await Barang.findByIdAndUpdate(
            item.barangId,
            { $inc: { stok: -stokQty(item) } },
            { session }
          );
        }

        // Update saldo piutang pelanggan jika Kredit
        if (isKredit && pelangganId && grandTotal > 0) {
          await Pelanggan.findByIdAndUpdate(
            pelangganId,
            { $inc: { saldoPiutang: grandTotal } },
            { session }
          );
        }

        return transaksi;
      });

      return NextResponse.json(result, { status: 201 });
    } catch (err: unknown) {
      lastError = err;
      // Check if it's a duplicate key error on refNo → retry
      const isMongoErr = (err as { code?: number; keyPattern?: Record<string, unknown> });
      if (
        isMongoErr?.code === 11000 &&
        isMongoErr?.keyPattern &&
        'refNo' in (isMongoErr.keyPattern || {})
      ) {
        if (attempt < MAX_RETRY_REFNO - 1) continue; // retry
      }
      const message = err instanceof Error ? err.message : 'Server error';
      return NextResponse.json({ error: message }, { status: 500 });
    } finally {
      await mongoSession.endSession();
    }
  }

  const message = lastError instanceof Error ? lastError.message : 'Server error';
  return NextResponse.json({ error: message }, { status: 500 });
}
