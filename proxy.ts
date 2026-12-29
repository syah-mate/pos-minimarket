import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import { COOKIE_NAME, COOKIE_OPTIONS, signToken, verifyToken } from "@/lib/session";
import User from "@/models/User";

const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/auth/logout"];
const RENEW_AFTER_SECONDS = 60 * 60;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Biarkan public routes & static files lewat
  if (
    PUBLIC_PATHS.some((p) => pathname.startsWith(p)) ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon")
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(COOKIE_NAME)?.value;
  const session = token ? verifyToken(token) : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ message: "Sesi habis, silakan login ulang" }, { status: 401 });
    }

    const loginUrl = new URL("/login", request.url);
    if (token) loginUrl.searchParams.set("expired", "1");
    return NextResponse.redirect(loginUrl);
  }

  const response = NextResponse.next();

  // Sliding session: selama user masih aktif memakai aplikasi, token diperbarui.
  const tokenAge = Date.now() / 1000 - session.iat;
  if (tokenAge > RENEW_AFTER_SECONDS) {
    await renewSession(response, session.userId);
  }

  return response;
}

async function renewSession(response: NextResponse, userId: string) {
  try {
    await connectDB();
    const user = await User.findById(userId).select("name username role menuPermissions isActive").lean();

    // User nonaktif tidak boleh diperpanjang; token lamanya dibiarkan habis.
    if (!user?.isActive) return;

    const token = signToken({
      userId,
      username: user.username,
      name: user.name,
      role: user.role,
      menuPermissions: user.menuPermissions ?? [],
    });
    response.cookies.set(COOKIE_NAME, token, COOKIE_OPTIONS);
  } catch (error) {
    // DB bermasalah: request tetap jalan, perpanjangan dicoba lagi di request berikutnya.
    console.error("[SESSION_RENEW_ERROR]", error);
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
