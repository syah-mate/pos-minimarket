import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Toko from '@/models/Toko';
import { requireRole } from '@/lib/authz';

// Info toko = satu dokumen. Bila belum pernah disimpan, pakai nilai dari .env
// (NEXT_PUBLIC_STORE_*) supaya nota tetap punya header seperti sebelumnya.
function envDefaults() {
  return {
    nama: process.env.NEXT_PUBLIC_STORE_NAME ?? '',
    alamat: process.env.NEXT_PUBLIC_STORE_ADDRESS ?? '',
    telepon: process.env.NEXT_PUBLIC_STORE_PHONE ?? '',
  };
}

export async function GET() {
  const auth = await requireRole(['admin', 'kasir']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const doc = await Toko.findOne().lean();
  if (!doc) return NextResponse.json({ ...envDefaults(), tersimpan: false });
  return NextResponse.json({
    nama: doc.nama ?? '',
    alamat: doc.alamat ?? '',
    telepon: doc.telepon ?? '',
    tersimpan: true,
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  try {
    const body = await req.json();
    const data = {
      nama: String(body.nama ?? '').trim(),
      alamat: String(body.alamat ?? '').trim(),
      telepon: String(body.telepon ?? '').trim(),
    };
    if (!data.nama) {
      return NextResponse.json({ message: 'Nama toko wajib diisi.' }, { status: 400 });
    }
    const doc = await Toko.findOneAndUpdate({}, { $set: data }, { new: true, upsert: true }).lean();
    return NextResponse.json({
      nama: doc?.nama ?? '',
      alamat: doc?.alamat ?? '',
      telepon: doc?.telepon ?? '',
      tersimpan: true,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal menyimpan';
    return NextResponse.json({ message }, { status: 400 });
  }
}
