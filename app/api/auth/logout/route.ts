import { NextResponse } from "next/server";
import { deleteSession } from "@/lib/session";

export async function POST() {
  await deleteSession();
  // Location relatif: request.url berisi alamat bind server (mis. 0.0.0.0), bukan
  // domain yang dibuka pengguna. 303 supaya browser membuka /login dengan GET.
  return new NextResponse(null, { status: 303, headers: { Location: "/login" } });
}
