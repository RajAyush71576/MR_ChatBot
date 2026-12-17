import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "./lib/auth";

/**
 * Gates every dashboard route behind the single shared-password session
 * cookie. /login, /api/* (including the WhatsApp webhook, which Meta calls
 * with no cookie and authenticates separately), and Next's own assets are
 * exempt — see the matcher below. (Next.js 16 renamed `middleware.ts` to
 * `proxy.ts`; proxy always runs on the Node.js runtime, so no `runtime`
 * config is needed — setting one would throw.)
 */
export const config = {
  matcher: ["/((?!login|api|_next/static|_next/image|favicon.ico).*)"],
};

export function proxy(req: NextRequest) {
  if (verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}
