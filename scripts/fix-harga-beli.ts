/**
 * Perbaiki `hargaBeli` yang masih per satuan BESAR (mis. per BOX isi 24) akibat
 * import Excel lama; aplikasi membacanya sebagai per satuan TERKECIL.
 *
 * Curiga bila isi terbesar > 1 dan hargaBeli > harga jual toko. Nilai baru: harga
 * pembelian terakhir (per satuan terkecil), atau hargaBeli / isi bila belum pernah dibeli.
 *
 * Default dry-run (hanya cetak). Tulis dengan --apply; backup koleksi barangs dulu.
 * Aman diulang. Production: set MONGODB_URI dari shell.
 *   npx tsx --env-file=.env.local scripts/fix-harga-beli.ts [--apply]
 */
import mongoose from 'mongoose';
import Barang from '../models/Barang';
import TransaksiBeli from '../models/TransaksiBeli';
import { getSatuanList } from '../lib/satuan';

const shouldApply = process.argv.includes('--apply');

/** Harga per satuan terkecil dari pembelian terakhir tiap barang. */
async function findLatestPurchasePrices() {
  const priceByBarangId: Record<string, number> = {};

  // Urut lama → baru, jadi pembelian yang lebih baru menimpa yang lama.
  const purchases = TransaksiBeli.find({}).select('items').sort({ tanggal: 1 }).lean().cursor();

  for await (const purchase of purchases) {
    for (const item of purchase.items) {
      if (!item.barangId || !(item.hrgBeli > 0)) continue;
      const isBoughtInLargerUnit = item.satuanType === 'beli' && item.isi > 1;
      priceByBarangId[item.barangId] = isBoughtInLargerUnit
        ? Math.round(item.hrgBeli / item.isi)
        : item.hrgBeli;
    }
  }
  return priceByBarangId;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI tidak ditemukan');

  console.log('Target:', new URL(uri).host);
  console.log(shouldApply ? 'Mode: APPLY (menulis ke database)' : 'Mode: dry-run (tidak menulis)');

  await mongoose.connect(uri);

  const latestPurchasePrices = await findLatestPurchasePrices();
  const barangList = await Barang.find({ hargaBeli: { $gt: 0 } })
    .select('kode nama hargaBeli hargaJualToko hargaJual satuanList satuanJual satuanBeli isi')
    .lean();

  const fixes: { _id: mongoose.Types.ObjectId; kode: string; nama: string; lama: number; baru: number }[] = [];

  for (const barang of barangList) {
    const satuanList = getSatuanList(barang);
    const isiTerbesar = satuanList[satuanList.length - 1].isi;
    const hargaJual = barang.hargaJualToko || barang.hargaJual;

    const isSuspect = isiTerbesar > 1 && hargaJual > 0 && barang.hargaBeli > hargaJual;
    if (!isSuspect) continue;

    const latestPrice = latestPurchasePrices[String(barang._id)];
    const baru = latestPrice ?? Math.round(barang.hargaBeli / isiTerbesar);
    fixes.push({ _id: barang._id, kode: barang.kode, nama: barang.nama, lama: barang.hargaBeli, baru });
  }

  for (const fix of fixes) {
    console.log(`${fix.kode}\t${fix.nama}\t${fix.lama} -> ${fix.baru}`);
  }
  console.log(`\n${barangList.length} barang diperiksa, ${fixes.length} perlu diperbaiki.`);

  if (shouldApply && fixes.length > 0) {
    const result = await Barang.bulkWrite(
      fixes.map((fix) => ({
        updateOne: { filter: { _id: fix._id }, update: { $set: { hargaBeli: fix.baru } } },
      })),
      { ordered: false },
    );
    console.log(`${result.modifiedCount} barang diperbarui.`);
  } else if (fixes.length > 0) {
    console.log('Dry-run: jalankan lagi dengan --apply untuk menulis.');
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
