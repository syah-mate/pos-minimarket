import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import TransaksiJual from '@/models/TransaksiJual';
import Barang from '@/models/Barang';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { stokQty } from '@/lib/satuan';
import { parsePaging, pagedJson, isReport, DEFAULT_LIMIT, MAX_LIMIT, REPORT_MAX_LIMIT } from '@/lib/paging';
import { escapeRegex } from '@/lib/searchTokens';
import { hitungBayar } from '@/lib/pembayaran';
import { ubahSaldoPiutang } from '@/lib/saldoPiutang';

/**
 * Field yang dicetak laporan penjualan (`?report=1`): union kebutuhan halaman
 * /dashboard/laporan/penjualan/*. Dokumen transaksi utuh membawa banyak field
 * yang tidak dipakai laporan (pelanggan, kas, keterangan, dll.).
 */
const REPORT_FIELDS = 'refNo tanggal jenis pembayaran operator disc';
const REPORT_ITEM_FIELDS =
  'items.barangId items.namaBarang items.qty items.harga items.discRp items.subtotal';

const KODE_REF = 'JL';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(TransaksiJual, KODE_REF, date);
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

  // Rentang tanggal eksplisit menang. Kalau tidak ada dan user tidak sedang mencari
  // apa pun, batasi 30 hari terakhir supaya halaman kasir tidak menunggu seluruh
  // riwayat. Pencarian (q), filter pelanggan, dan daftar piutang tetap melihat
  // seluruh riwayat — piutang lama tidak boleh hilang dari layar.
  // `allDates=1` dipakai daftar infinite scroll yang memuat riwayat bertahap.
  const allDates = searchParams.get('allDates') === '1';
  const tglDari = searchParams.get('tglDari');
  const tglSampai = searchParams.get('tglSampai');
  if (tglDari || tglSampai) {
    const range: Record<string, Date> = {};
    if (tglDari) range.$gte = new Date(tglDari);
    if (tglSampai) range.$lte = new Date(tglSampai);
    filter.tanggal = range;
  } else if (!q && !pelangganId && !piutangOnly && !allDates) {
    filter.tanggal = { $gte: new Date(Date.now() - 30 * 864e5) };
  }

  // `items` hanya dipakai pemanggil yang memintanya (picker return penjualan).
  // Untuk tampilan daftar, array items yang di-embed adalah bagian terbesar dokumen.
  const includeItems = searchParams.get('includeItems') === '1';
  const select = report
    ? `${REPORT_FIELDS}${includeItems ? ` ${REPORT_ITEM_FIELDS}` : ''}`
    : includeItems ? '' : '-items';

  return pagedJson(
    TransaksiJual,
    filter,
    parsePaging(searchParams, DEFAULT_LIMIT, report ? REPORT_MAX_LIMIT : MAX_LIMIT),
    { sort: { tanggal: -1, createdAt: -1 }, select }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  // kasMutasi dihitung server, abaikan kiriman klien.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { items = [], pembayaran, grandTotal, pelangganId, tanggal, kasMutasi: _km, ...rest } = body;
  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  // Nominal bayar & kembalian dihitung ulang di server, bukan dipercaya dari klien.
  const hasilBayar = hitungBayar(pembayaran, grandTotal, body.bayar, pelangganId);
  if (!hasilBayar.ok) return NextResponse.json({ error: hasilBayar.error }, { status: 400 });
  const { bayar, kembalian } = hasilBayar;

  return simpanTransaksiBaru(TransaksiJual, KODE_REF, tanggalDate, body, async (meta, session) => {
    const isKredit = pembayaran !== 'Cash';
    const piutang = isKredit ? grandTotal - bayar : 0;
    // Uang yang diterima (Cash penuh, atau sebagian pada kurang bayar) masuk ke kas.
    const diterima = isKredit ? bayar : grandTotal;
    const kasMutasi = rest.kasId && diterima > 0 ? diterima : 0;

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
      ...rest, ...meta, tanggal: tanggalDate, pembayaran,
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

    // Update saldo piutang pelanggan/cabang jika Kredit
    if (pelangganId && piutang > 0) {
      await ubahSaldoPiutang(pelangganId, piutang, session);
    }

    return transaksi;
  });
}
