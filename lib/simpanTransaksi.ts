/**
 * Penyimpanan transaksi baru: penentuan nomor referensi dan pengaman simpan ganda.
 * Dipakai POST transaksi jual/beli, return, terima return, bayar hutang, dan
 * terima piutang.
 */
import { createHash } from 'crypto';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import { NextResponse } from 'next/server';

const MAX_PERCOBAAN = 10;

/** Error yang pesannya aman ditampilkan ke pengguna (HTTP 409). */
class KonflikError extends Error {}

/** Field yang harus ikut disimpan di dokumen baru. */
export interface MetaTransaksi {
  refNo: string;
  idemKey?: string;
  idemHash?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyModel = Model<any>;

function prefixTanggal(kode: string, tanggal: Date): string {
  const dd = String(tanggal.getDate()).padStart(2, '0');
  const mm = String(tanggal.getMonth() + 1).padStart(2, '0');
  const yy = String(tanggal.getFullYear()).slice(-2);
  return `${kode}-${dd}${mm}${yy}`;
}

/**
 * Nomor terbesar + 1 (bukan jumlah dokumen + 1), jadi tetap benar walau ada
 * transaksi yang dihapus atau nomor yang dilompati. Dibandingkan sebagai angka
 * karena urutan teks salah setelah 999.
 */
async function nomorBerikut(model: AnyModel, prefix: string, session?: ClientSession): Promise<string> {
  const docs = await model
    .find({ refNo: { $regex: `^${prefix}\\d{3,6}$` } })
    .select('refNo')
    .session(session ?? null)
    .lean<{ refNo: string }[]>();
  const terbesar = docs.reduce((max, d) => Math.max(max, Number(d.refNo.slice(prefix.length))), 0);
  return `${prefix}${String(terbesar + 1).padStart(3, '0')}`;
}

/** Perkiraan nomor untuk ditampilkan di form. Nomor final ditentukan saat simpan. */
export function generateRefNo(model: AnyModel, kode: string, tanggal: Date): Promise<string> {
  return nomorBerikut(model, prefixTanggal(kode, tanggal));
}

async function tentukanRefNo(
  model: AnyModel, kode: string, tanggal: Date,
  usulan: string, manual: boolean, session: ClientSession
): Promise<string> {
  if (usulan) {
    const terpakai = await model.exists({ refNo: usulan }).session(session);
    if (!terpakai) return usulan;
    if (manual) {
      throw new KonflikError(`No. ref ${usulan} sudah dipakai transaksi lain. Gunakan nomor lain.`);
    }
  }
  // Nomor pengganti tetap di seri tanggal yang sama dengan yang tampil di form.
  const prefixUsulan = usulan.match(new RegExp(`^${kode}-\\d{6}`))?.[0];
  return nomorBerikut(model, prefixUsulan ?? prefixTanggal(kode, tanggal), session);
}

/** Sidik jari isi form, tanpa field yang boleh berbeda antar percobaan simpan. */
function hashIsi(body: Record<string, unknown>): string {
  const isi = { ...body };
  for (const k of ['idemKey', 'refNo', 'refNoManual', 'cetakNota']) delete isi[k];
  return createHash('sha256').update(JSON.stringify(isi)).digest('hex');
}

function bentrokUnik(err: unknown): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && !!e.keyPattern && ('refNo' in e.keyPattern || 'idemKey' in e.keyPattern);
}

/**
 * Jalankan `simpan` dalam transaksi MongoDB dengan nomor referensi yang dijamin
 * belum terpakai. Dari `body`:
 * - `refNo`: nomor yang tampil di form; diganti otomatis kalau sudah terpakai.
 * - `refNoManual`: nomor diketik pengguna; kalau terpakai ditolak, bukan diganti.
 * - `idemKey`: ID unik form; simpan ulang mengembalikan transaksi yang sudah ada.
 */
export async function simpanTransaksiBaru(
  model: AnyModel,
  kode: string,
  tanggal: Date,
  body: Record<string, unknown>,
  simpan: (meta: MetaTransaksi, session: ClientSession) => Promise<unknown>
): Promise<NextResponse> {
  const usulan = typeof body.refNo === 'string' ? body.refNo.trim() : '';
  const manual = body.refNoManual === true;
  const idemKey = typeof body.idemKey === 'string' && body.idemKey ? body.idemKey : undefined;
  const idemHash = idemKey ? hashIsi(body) : undefined;

  for (let percobaan = 1; ; percobaan++) {
    const mongoSession = await mongoose.startSession();
    try {
      const hasil = await mongoSession.withTransaction(async (session) => {
        if (idemKey) {
          const ada = await model.findOne({ idemKey }).select('+idemHash').session(session);
          if (ada) {
            if (ada.idemHash !== idemHash) {
              throw new KonflikError(
                `Transaksi ini sudah tersimpan sebagai ${ada.refNo}, tetapi isinya berbeda. ` +
                'Tutup form lalu periksa daftar transaksi.'
              );
            }
            return { doc: ada, status: 200 };
          }
        }
        const refNo = await tentukanRefNo(model, kode, tanggal, usulan, manual, session);
        return { doc: await simpan({ refNo, idemKey, idemHash }, session), status: 201 };
      });
      return NextResponse.json(hasil.doc, { status: hasil.status });
    } catch (err: unknown) {
      if (bentrokUnik(err)) {
        if (percobaan < MAX_PERCOBAAN) continue;
        return NextResponse.json(
          { error: 'Nomor transaksi sedang dipakai bersamaan. Silakan simpan lagi.' },
          { status: 409 }
        );
      }
      console.error(`Gagal menyimpan transaksi ${kode}:`, err);
      const message = err instanceof Error ? err.message : 'Server error';
      return NextResponse.json({ error: message }, { status: err instanceof KonflikError ? 409 : 500 });
    } finally {
      await mongoSession.endSession();
    }
  }
}

/** Validasi nomor saat edit, dipanggil SEBELUM stok/saldo lama di-revert. */
export async function cekRefNoEdit(model: AnyModel, id: string, refNo: unknown): Promise<string | null> {
  if (refNo === undefined) return null;
  const nomor = String(refNo ?? '').trim();
  if (!nomor) return 'No. ref harus diisi.';
  const terpakai = await model.exists({ refNo: nomor, _id: { $ne: id } });
  return terpakai ? `No. ref ${nomor} sudah dipakai transaksi lain. Gunakan nomor lain.` : null;
}
