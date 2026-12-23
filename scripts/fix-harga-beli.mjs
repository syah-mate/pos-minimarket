/**
 * Perbaiki `hargaBeli` yang masih per satuan BESAR (mis. per BOX isi 24) akibat
 * import Excel lama; aplikasi membacanya sebagai per satuan TERKECIL.
 *
 * Curiga bila isi terbesar > 1 dan hargaBeli > harga jual toko. Nilai baru: harga
 * pembelian terakhir (per satuan terkecil), atau hargaBeli / isi bila belum pernah dibeli.
 *
 * Skrip ini berdiri sendiri (tidak import kode project), jadi cukup di-scp satu
 * file ke server dan dijalankan dari folder bundle (butuh node_modules/mongoose).
 * Default dry-run (hanya cetak). Tulis dengan --apply; backup dulu (./backupDb.sh).
 *
 *   node --env-file=.env.production fix-harga-beli.mjs [--apply]
 */
import mongoose from 'mongoose';

const shouldApply = process.argv.includes('--apply');

/** Isi satuan terbesar; sama dengan getSatuanList() di lib/satuan.ts. */
function largestIsi(barang) {
  if (barang.satuanList?.length > 0) {
    return Math.max(...barang.satuanList.map((satuan) => Number(satuan.isi) || 1));
  }
  const hasLargerUnit = barang.satuanBeli && barang.satuanBeli !== barang.satuanJual;
  return hasLargerUnit ? Number(barang.isi) || 1 : 1;
}

/** Harga per satuan terkecil dari pembelian terakhir tiap barang. */
async function findLatestPurchasePrices(db) {
  const priceByBarangId = {};

  // Urut lama -> baru, jadi pembelian yang lebih baru menimpa yang lama.
  const purchases = db.collection('transaksibelis').find({}, { projection: { items: 1 } }).sort({ tanggal: 1 });

  for await (const purchase of purchases) {
    for (const item of purchase.items ?? []) {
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
  const db = mongoose.connection.db;

  const latestPurchasePrices = await findLatestPurchasePrices(db);
  const barangList = await db.collection('barangs').find({ hargaBeli: { $gt: 0 } }).toArray();

  const fixes = [];

  for (const barang of barangList) {
    const isiTerbesar = largestIsi(barang);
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
    const result = await db.collection('barangs').bulkWrite(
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
