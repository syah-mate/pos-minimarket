import mongoose, { Schema, Document, Model } from 'mongoose';

// Informasi toko yang sedang dipakai (satu dokumen saja). Tampil di header
// nota penjualan & pembelian.
export interface IToko extends Document {
  nama: string;
  alamat: string;
  telepon: string;
  createdAt: Date;
  updatedAt: Date;
}

const TokoSchema = new Schema<IToko>(
  {
    nama:    { type: String, default: '', trim: true },
    alamat:  { type: String, default: '', trim: true },
    telepon: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

const Toko: Model<IToko> =
  mongoose.models.Toko ?? mongoose.model<IToko>('Toko', TokoSchema);

export default Toko;
