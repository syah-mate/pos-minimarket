/**
 * Logika server mutasi kas: validasi input, nomor referensi, dan pemindahan
 * saldo antar kas. Dipakai POST, PUT, dan DELETE /api/mutasi-kas.
 */
import type { ClientSession } from 'mongoose';
import { isValidObjectId } from 'mongoose';
import Kas from '@/models/Kas';
import MutasiKas from '@/models/MutasiKas';

/** Error yang pesannya aman ditampilkan ke pengguna (HTTP 400). */
export class MutasiError extends Error {}

export interface InputMutasi {
  tanggal: Date;
  kasDariId: string;
  kasKeId: string;
  keterangan: string;
  jumlah: number;
}

export function parseInput(body: Record<string, unknown>): InputMutasi {
  const kasDariId = String(body.kasDariId ?? '');
  const kasKeId = String(body.kasKeId ?? '');
  const jumlah = Math.round(Number(body.jumlah) * 100) / 100;
  const tanggal = body.tanggal ? new Date(String(body.tanggal)) : new Date();

  if (!isValidObjectId(kasDariId)) throw new MutasiError('Pilih kas asal (Kredit).');
  if (!isValidObjectId(kasKeId)) throw new MutasiError('Pilih kas tujuan (Debet).');
  if (kasDariId === kasKeId) throw new MutasiError('Kas asal dan kas tujuan tidak boleh sama.');
  if (!Number.isFinite(jumlah) || jumlah <= 0) throw new MutasiError('Jumlah harus lebih dari 0.');
  if (isNaN(tanggal.getTime())) throw new MutasiError('Tanggal tidak valid.');

  return {
    tanggal,
    kasDariId,
    kasKeId,
    keterangan: String(body.keterangan ?? '').trim(),
    jumlah,
  };
}

/** R34-ddmmyy### — urutan dari nomor terbesar hari itu (aman setelah ada yang dihapus). */
export async function generateRefNo(tanggal: Date, session?: ClientSession): Promise<string> {
  const dd = String(tanggal.getDate()).padStart(2, '0');
  const mm = String(tanggal.getMonth() + 1).padStart(2, '0');
  const yy = String(tanggal.getFullYear()).slice(-2);
  const prefix = `R34-${dd}${mm}${yy}`;
  const last = await MutasiKas.findOne({ refNo: { $regex: `^${prefix}` } })
    .sort({ refNo: -1 })
    .select('refNo')
    .session(session ?? null)
    .lean();
  const lastSeq = last?.refNo ? parseInt(last.refNo.slice(prefix.length), 10) : 0;
  return `${prefix}${String((isNaN(lastSeq) ? 0 : lastSeq) + 1).padStart(3, '0')}`;
}

/**
 * Pindahkan `jumlah` dari kas asal ke kas tujuan. Saldo kas asal dicek secara
 * atomik (tidak boleh minus). Mengembalikan data kas untuk disalin ke dokumen.
 */
export async function pindahkanSaldo(
  input: Pick<InputMutasi, 'kasDariId' | 'kasKeId' | 'jumlah'>,
  session: ClientSession
) {
  const ke = await Kas.findById(input.kasKeId).select('kode nama').session(session).lean<{ kode: string; nama: string }>();
  if (!ke) throw new MutasiError('Kas tujuan (Debet) tidak ditemukan.');

  const dari = await Kas.findOneAndUpdate(
    { _id: input.kasDariId, saldo: { $gte: input.jumlah } },
    { $inc: { saldo: -input.jumlah } },
    { session, new: true }
  ).lean<{ kode: string; nama: string }>();
  if (!dari) {
    const ada = await Kas.findById(input.kasDariId).select('nama saldo').session(session).lean<{ nama: string; saldo: number }>();
    if (!ada) throw new MutasiError('Kas asal (Kredit) tidak ditemukan.');
    throw new MutasiError(
      `Saldo ${ada.nama} tidak cukup (saldo ${new Intl.NumberFormat('id-ID').format(ada.saldo || 0)}).`
    );
  }

  await Kas.updateOne({ _id: input.kasKeId }, { $inc: { saldo: input.jumlah } }, { session });

  return {
    kasDariKode: dari.kode,
    kasDariNama: dari.nama,
    kasKeKode: ke.kode,
    kasKeNama: ke.nama,
  };
}

/** Batalkan efek saldo sebuah mutasi (untuk edit & hapus). */
export async function batalkanSaldo(
  doc: { kasDariId: string; kasKeId: string; jumlah: number },
  session: ClientSession
) {
  await Kas.updateOne({ _id: doc.kasDariId }, { $inc: { saldo: doc.jumlah } }, { session });
  await Kas.updateOne({ _id: doc.kasKeId }, { $inc: { saldo: -doc.jumlah } }, { session });
}

/** Respons error seragam: MutasiError → 400, lainnya → 500. */
export function errorStatus(err: unknown): { message: string; status: number } {
  if (err instanceof MutasiError) return { message: err.message, status: 400 };
  return { message: err instanceof Error ? err.message : 'Server error', status: 500 };
}
