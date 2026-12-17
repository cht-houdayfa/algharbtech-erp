import { connection } from "next/server";
import { getAdmissionInfo } from "@/lib/admission";
import { odooUrl } from "@/lib/odoo";
import { currentDb, routeHeaders } from "@/lib/tenant";

/** The school's logo (company logo in Odoo), for its public pages: login and online admission. */
export async function GET() {
  await connection(); // per request: the school is the database of the visitor's address
  const info = await getAdmissionInfo("fr");
  if (!info?.logo || !info.company_id) return new Response(null, { status: 404 });
  try {
    const res = await fetch(odooUrl(`/web/binary/company_logo?company=${info.company_id}`), {
      headers: routeHeaders(await currentDb()),
      cache: "no-store",
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return new Response(null, { status: 404 });
    return new Response(res.body, {
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
