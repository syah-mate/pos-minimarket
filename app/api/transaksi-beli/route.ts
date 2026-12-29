import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import TransaksiBeli from '@/models/TransaksiBeli';
import Barang from '@/models/Barang';
import Supplier from '@/models/Supplier';
import Kas from '@/models/Kas';
import { requireRole } from '@/lib/authz';
import { generateRefNo, simpanTransaksiBaru } from '@/lib/simpanTransaksi';
import { hitungBayar } from '@/lib/pembayaran';
import { parsePaging, pagedJson, isReport, DEFAULT_LIMIT, MAX_LIMIT, REPORT_MAX_LIMIT } from '@/lib/paging';

/**
 * Field yang dicetak laporan pembelian (`?report=1`): union kebutuhan halaman
 * /dashboard/laporan/pembelian/*.
 */
const REPORT_FIELDS =
  'refNo tanggal supplierId supplierNama supplierAlamat pembayaran operator disc ppn grandTotal';
const REPORT_ITEM_FIELDS =
  'items.barangId items.namaBarang items.satuan items.satuanType items.isi items.qty ' +
  'items.hrgBeli items.disc items.rupiah';

const KODE_REF = 'BL';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const { searchParams } = new URL(req.url);

  // Return next refNo
  if (searchParams.get('action') === 'next-ref') {
    const dateStr = searchParams.get('date');
    const date = dateStr ? new Date(dateStr) : new Date();
    const refNo = await generateRefNo(TransaksiBeli, KODE_REF, date);
    return NextResponse.json({ refNo });
  }

  const q = searchParams.get('q') ?? '';
  const barangId = searchParams.get('barangId') ?? '';
  const supplierId = searchParams.get('supplierId') ?? '';
  const hutangOnly = searchParams.get('hutangOnly') === '1';
  const tglDari = searchParams.get('tglDari') ?? '';
  const tglSampai = searchParams.get('tglSampai') ?? '';
  const tipe = searchParams.get('tipe') ?? ''; // 'langsung' | 'po'
  const filter: Record<string, unknown> = {};
  if (q) {
    filter.$or = [
      { refNo:        { $regex: q, $options: 'i' } },
      { supplierNama: { $regex: q, $options: 'i' } },
      { keterangan:   { $regex: q, $options: 'i' } },
    ];
  }
  if (barangId) {
    filter['items.barangId'] = barangId;
  }
  if (supplierId) {
    filter.supplierId = supplierId;
  }
  // Pembelian tempo = semua selain Cash ('1 Minggu', ..., 'Custom', dan 'Tempo' lama).
  if (hutangOnly) {
    filter.pembayaran = { $ne: 'Cash' };
    filter.hutang = { $gt: 0 };
  }
  // Date range filter
  if (tglDari || tglSampai) {
    filter.tanggal = {} as Record<string, Date>;
    if (tglDari) (filter.tanggal as Record<string, Date>).$gte = new Date(tglDari);
    if (tglSampai) (filter.tanggal as Record<string, Date>).$lte = new Date(tglSampai + 'T23:59:59.999Z');
  }
  // Tipe filter: langsung = Cash, po = tempo (selain Cash)
  if (tipe === 'langsung') {
    filter.pembayaran = 'Cash';
  } else if (tipe === 'po') {
    filter.pembayaran = { $ne: 'Cash' };
  }
  // Default 30 hari terakhir kalau user tidak sedang memfilter apa pun, supaya
  // halaman pembelian tidak menunggu seluruh riwayat selesai dimuat.
  // `allDates=1` dipakai daftar infinite scroll yang memuat riwayat bertahap.
  const allDates = searchParams.get('allDates') === '1';
  if (!allDates && !tglDari && !tglSampai && !q && !barangId && !supplierId && !hutangOnly && !tipe) {
    filter.tanggal = { $gte: new Date(Date.now() - 30 * 864e5) };
  }

  // items hanya dipakai pemanggil yang memintanya (picker return pembelian & laporan).
  const includeItems = searchParams.get('includeItems') === '1';
  const report = isReport(searchParams);
  const select = report
    ? `${REPORT_FIELDS}${includeItems ? ` ${REPORT_ITEM_FIELDS}` : ''}`
    : includeItems ? '' : '-items';

  return pagedJson(
    TransaksiBeli,
    filter,
    parsePaging(searchParams, DEFAULT_LIMIT, report ? REPORT_MAX_LIMIT : MAX_LIMIT),
    { sort: { tanggal: -1, createdAt: -1 }, select }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const body = await req.json();
  body.operator = auth.session.name;
  const {
    items = [],
    updateHargaJual,
    tanggal,
    supplierId,
    pembayaran,
    grandTotal,
    disc,
    ppn,
    subtotal,
    kasId,
    // kasMutasi dihitung server, abaikan kiriman klien.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    kasMutasi: _km,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    hutangMutasi: _hm,
    ...rest
  } = body;

  const tanggalDate = tanggal ? new Date(tanggal) : new Date();

  // Nominal bayar & kembalian dihitung ulang di server, bukan dipercaya dari klien.
  const hasilBayar = hitungBayar(pembayaran, grandTotal, body.bayar);
  if (!hasilBayar.ok) return NextResponse.json({ error: hasilBayar.error }, { status: 400 });
  const { bayar, kembalian } = hasilBayar;

  return simpanTransaksiBaru(TransaksiBeli, KODE_REF, tanggalDate, body, async (meta, session) => {
    const lunas = pembayaran === 'Cash' ? grandTotal : 0;
    const hutang = pembayaran !== 'Cash' ? grandTotal : 0;
    // Pembelian Cash → uang keluar dari kas yang dipilih.
    const kasMutasi = pembayaran === 'Cash' && kasId && grandTotal > 0 ? grandTotal : 0;
    // Pembelian tempo (selain Cash) → hutang ke supplier bertambah.
    const hutangMutasi = pembayaran !== 'Cash' && supplierId && grandTotal > 0 ? grandTotal : 0;

    const [transaksi] = await TransaksiBeli.create([{
      ...rest,
      ...meta,
      tanggal: tanggalDate,
      supplierId: supplierId || '',
      kasId: kasId || '',
      kasMutasi,
      hutangMutasi,
      bayar,
      kembalian,
      pembayaran,
      grandTotal: grandTotal || 0,
      disc: disc || 0,
      ppn: ppn || 0,
      subtotal: subtotal || 0,
      lunas,
      hutang,
      items,
      updateHargaJual: updateHargaJual ?? false,
    }], { session });

    // Update stok barang
    for (const item of items) {
      if (!item.barangId) continue;
      const stokTambah =
        item.satuanType === 'beli'
          ? item.qty * (item.isi || 1)
          : item.qty;
      const updateOps: Record<string, unknown> = { $inc: { stok: stokTambah } };
      const hargaSet: Record<string, number> = {};
      // Update harga beli per-pcs ke master barang, dirata-rata sederhana
      // antara harga beli lama dan harga beli pembelian ini (tidak tergantung stok)
      const hrgBeliPcs = item.satuanType === 'beli' && item.isi > 1
        ? Math.round(item.hrgBeli / item.isi)
        : item.hrgBeli;
      if (hrgBeliPcs > 0) {
        const barangLama = await Barang.findById(item.barangId).session(session);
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
      await Barang.findByIdAndUpdate(item.barangId, updateOps, { session });
    }

    // Update saldo hutang supplier jika tempo
    if (hutangMutasi > 0) {
      await Supplier.findByIdAndUpdate(
        supplierId,
        { $inc: { saldoHutang: hutangMutasi } },
        { session }
      );
    }

    // Kurangi saldo kas jika Cash
    if (kasMutasi > 0) {
      await Kas.findByIdAndUpdate(kasId, { $inc: { saldo: -kasMutasi } }, { session });
    }

    return transaksi;
  });
}
