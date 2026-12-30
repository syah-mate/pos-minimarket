import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import KoreksiStok from "@/models/KoreksiStok";
import { requireRole } from "@/lib/authz";
import { terapkanKoreksi } from "@/lib/koreksiStok";
import { parsePaging, pagedJson } from '@/lib/paging';

export async function GET(request: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  await connectDB();
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const query = q
    ? {
        $or: [
          { refNo: { $regex: q, $options: "i" } },
          { userName: { $regex: q, $options: "i" } },
        ],
      }
    : {};

  return pagedJson(KoreksiStok, query, parsePaging(request.nextUrl.searchParams), {
    sort: { createdAt: -1 },
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireRole(['admin']);
  if (!auth.ok) return auth.response;

  const body = await request.json();

  const mongoSession = await mongoose.startSession();
  try {
    await connectDB();

    const result = await mongoSession.withTransaction(async (session) => {
      // Auto-generate refNo: KS-YYMMDDXXX
      const now = new Date();
      const yymmdd =
        String(now.getFullYear()).slice(2) +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0");
      const prefix = `KS-${yymmdd}`;
      const last = await KoreksiStok.findOne({ refNo: { $regex: `^${prefix}` } })
        .sort({ refNo: -1 })
        .session(session)
        .lean();
      let seq = 1;
      if (last?.refNo) {
        const lastSeq = parseInt(last.refNo.slice(-3), 10);
        if (!isNaN(lastSeq)) seq = lastSeq + 1;
      }
      const refNo = `${prefix}${String(seq).padStart(3, "0")}`;

      // Set stok master barang; stok lalu & selisih dihitung dari stok saat ini.
      const items = await terapkanKoreksi(Array.isArray(body.items) ? body.items : [], session);

      const [doc] = await KoreksiStok.create([{
        ...body,
        items,
        refNo,
        userId: auth.session.userId,
        userName: auth.session.name,
      }], { session });

      return doc;
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Gagal menyimpan data";
    return NextResponse.json({ message: msg }, { status: 400 });
  } finally {
    await mongoSession.endSession();
  }
}
