import mongoose, { Schema, Document, Model } from 'mongoose';
import { idemPlugin } from '../lib/idemPlugin';

export type JenisJual = 'toko' | 'partai' | 'cabang';

export interface IItemJual {
  barangId: string;
  namaBarang: string;
  satuan: string;
  /** Isi satuan dalam satuan terkecil (1 = satuan terkecil). */
  isi: number;
  stok: number;
  lokasi: string;
  qty: number;
  harga: number;
  discPct: number;
  discRp: number;
  subtotal: number;
}

export interface ITransaksiJual extends Document {
  refNo: string;
  tanggal: Date;
  jenis: JenisJual;
  pelangganId: string;
  pelangganKode: string;
  pelangganNama: string;
  pelangganAlamat: string;
  kasId: string;
  kasKode: string;
  kasNama: string;
  /** Nominal yang sudah ditambahkan ke saldo kas (penjualan Cash). Dipakai untuk revert saat edit/hapus. */
  kasMutasi: number;
  spg: string;
  pembayaran: 'Cash' | '1 Minggu' | '2 Minggu' | '3 Minggu' | '4 Minggu' | 'Custom';
  tempoHari: number;
  jatuhTempo: Date | null;
  keterangan: string;
  items: IItemJual[];
  subtotal: number;
  disc: number;
  ppn: number;
  grandTotal: number;
  /** Nominal uang yang diserahkan pelanggan (Cash). 0 = tempo / tidak tercatat. */
  bayar: number;
  /** bayar - grandTotal, dihitung server. */
  kembalian: number;
  piutang: number;
  lunasPiutang: number;
  piutangLunasTanggal: Date | null;
  piutangLunasOperator: string;
  operator: string;
  cetakNota: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ItemJualSchema = new Schema<IItemJual>(
  {
    barangId:   { type: String, default: '' },
    namaBarang: { type: String, default: '' },
    satuan:     { type: String, default: '' },
    isi:        { type: Number, default: 1, min: 1 },
    stok:       { type: Number, default: 0 },
    lokasi:     { type: String, default: '' },
    qty:        { type: Number, default: 0 },
    harga:      { type: Number, default: 0 },
    discPct:    { type: Number, default: 0 },
    discRp:     { type: Number, default: 0 },
    subtotal:   { type: Number, default: 0 },
  },
  { _id: false }
);

const TransaksiJualSchema = new Schema<ITransaksiJual>(
  {
    refNo:          { type: String, required: true, unique: true, trim: true },
    tanggal:        { type: Date, required: true, default: Date.now },
    jenis:          { type: String, enum: ['toko', 'partai', 'cabang'], default: 'toko' },
    pelangganId:    { type: String, default: '' },
    pelangganKode:  { type: String, default: '' },
    pelangganNama:  { type: String, default: '' },
    pelangganAlamat:{ type: String, default: '' },
    kasId:          { type: String, default: '' },
    kasKode:        { type: String, default: '' },
    kasNama:        { type: String, default: '' },
    kasMutasi:      { type: Number, default: 0 },
    spg:            { type: String, default: '' },
    pembayaran:     { type: String, enum: ['Cash', 'Kredit', '1 Minggu', '2 Minggu', '3 Minggu', '4 Minggu', 'Custom'], default: 'Cash' },
    tempoHari:      { type: Number, default: 0 },
    jatuhTempo:     { type: Date, default: null },
    keterangan:     { type: String, default: '' },
    items:          { type: [ItemJualSchema], default: [] },
    subtotal:       { type: Number, default: 0 },
    disc:           { type: Number, default: 0 },
    ppn:            { type: Number, default: 0 },
    grandTotal:     { type: Number, default: 0 },
    bayar:          { type: Number, default: 0 },
    kembalian:      { type: Number, default: 0 },
    piutang:           { type: Number, default: 0 },
    lunasPiutang:      { type: Number, default: 0 },
    piutangLunasTanggal:  { type: Date, default: null },
    piutangLunasOperator: { type: String, default: '' },
    operator:          { type: String, default: '' },
    cetakNota:      { type: Boolean, default: false },
  },
  { timestamps: true }
);

// ─── Indexes untuk filter & sort riwayat transaksi ─────────────────────────
TransaksiJualSchema.plugin(idemPlugin);
TransaksiJualSchema.index({ tanggal: -1, createdAt: -1 });
TransaksiJualSchema.index({ pelangganId: 1, tanggal: -1 });
TransaksiJualSchema.index({ jenis: 1, tanggal: -1 });
TransaksiJualSchema.index({ pembayaran: 1, piutang: 1 });
TransaksiJualSchema.index({ 'items.barangId': 1 });

const TransaksiJual: Model<ITransaksiJual> =
  mongoose.models.TransaksiJual ??
  mongoose.model<ITransaksiJual>('TransaksiJual', TransaksiJualSchema);

export default TransaksiJual;
