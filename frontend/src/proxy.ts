import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale, locales } from "@/i18n/config";

function preferredLocale(request: NextRequest) {
  const header = request.headers.get("accept-language") ?? "";
  for (const part of header.split(",")) {
    const code = part.split(";")[0].trim().slice(0, 2).toLowerCase();
    if ((locales as readonly string[]).includes(code)) return code;
  }
  return defaultLocale;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasLocale = locales.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`));
  if (hasLocale) {
    // Fast gate only: pages re-check (and decrypt) the session on the server.
    const isPublic = /^\/[a-z]{2}\/(login|invite|pricing|signup(\/done)?|admission(\/status)?|bus\/(pair\/)?[A-Za-z0-9_-]{20,64}|pay\/\d+(\/return)?|parent\/pay\/\d+\/return)\/?$/.test(pathname);
    if (process.env.ODOO_URL && !isPublic && !request.cookies.has("algharb_session")) {
      const lang = pathname.split("/")[1];
      return NextResponse.redirect(new URL(`/${lang}/login`, request.url));
    }
    return;
  }
  request.nextUrl.pathname = `/${preferredLocale(request)}${pathname}`;
  return NextResponse.redirect(request.nextUrl);
}

export const config = {
  matcher: ["/((?!_next|api/|favicon.ico|.*\\..*).*)"],
};
