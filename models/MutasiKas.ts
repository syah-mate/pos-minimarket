import mongoose, { Document, Model, Schema } from 'mongoose';

/**
 * Pemindahan saldo antar kas. Kredit = kas asal (saldo berkurang),
 * Debet = kas tujuan (saldo bertambah), masing-masing sebesar `jumlah`.
 * Kode & nama kas disalin supaya riwayat tetap terbaca walau master kas berubah.
 */
export interface IMutasiKas extends Document {
  refNo: string;
  tanggal: Date;
  kasDariId: string;
  kasDariKode: string;
  kasDariNama: string;
  kasKeId: string;
  kasKeKode: string;
  kasKeNama: string;
  keterangan: string;
  jumlah: number;
  operator: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
}

const MutasiKasSchema = new Schema<IMutasiKas>(
  {
    refNo:       { type: String, required: true, unique: true, trim: true, uppercase: true },
    tanggal:     { type: Date, required: true, default: Date.now },
    kasDariId:   { type: String, required: true },
    kasDariKode: { type: String, default: '' },
    kasDariNama: { type: String, default: '' },
    kasKeId:     { type: String, required: true },
    kasKeKode:   { type: String, default: '' },
    kasKeNama:   { type: String, default: '' },
    keterangan:  { type: String, default: '', trim: true },
    jumlah:      { type: Number, required: true, min: 0 },
    operator:    { type: String, default: '' },
    userId:      { type: String, default: '' },
  },
  { timestamps: true }
);

MutasiKasSchema.index({ tanggal: -1, createdAt: -1 });

const MutasiKas: Model<IMutasiKas> =
  mongoose.models.MutasiKas || mongoose.model<IMutasiKas>('MutasiKas', MutasiKasSchema);

export default MutasiKas;
