import type { Schema } from 'mongoose';

/**
 * Field pengaman simpan ganda (lihat lib/simpanTransaksi.ts). Index unik hanya
 * berlaku untuk dokumen yang punya idemKey, jadi data lama tidak terpengaruh.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function idemPlugin(schema: Schema<any>) {
  schema.add({
    idemKey:  { type: String, select: false },
    idemHash: { type: String, select: false },
  });
  schema.index(
    { idemKey: 1 },
    { unique: true, partialFilterExpression: { idemKey: { $type: 'string' } } }
  );
}
