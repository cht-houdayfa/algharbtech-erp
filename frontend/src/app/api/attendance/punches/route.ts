import { odooUrl } from "@/lib/odoo";
import { currentDb, routeHeaders } from "@/lib/tenant";

// Where devices and other systems send their readings: passed on to the company's own database (Odoo checks
// the secret). On the company's address, so it works the same with one database or one per company.
const MAX_BYTES = 512 * 1024;

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return Response.json({ error: "too_large" }, { status: 413 });
  const body = await request.text();
  if (body.length > MAX_BYTES) return Response.json({ error: "too_large" }, { status: 413 });
  try {
    const res = await fetch(odooUrl("/algharb/attendance/punches"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: request.headers.get("authorization") ?? "",
        ...routeHeaders(await currentDb()),
      },
      body,
      cache: "no-store",
    });
    return new Response(await res.text(), { status: res.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 502 });
  }
}
