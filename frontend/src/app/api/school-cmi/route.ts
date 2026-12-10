import { odooConfigured, odooUrl } from "@/lib/odoo";
import { currentDb, routeHeaders } from "@/lib/tenant";

// CMI's server-to-server result of a school fee card payment. It reaches the school's own site, so the
// request's host picks the school's database; Odoo checks the signature with that school's store key.
export async function POST(request: Request) {
  if (!odooConfigured()) return new Response("FAILURE", { status: 503 });
  const body = await request.text();
  if (body.length > 20000) return new Response("FAILURE", { status: 413 });
  const res = await fetch(odooUrl("/algharb/school/cmi/callback"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...routeHeaders(await currentDb()) },
    body,
    cache: "no-store",
  }).catch(() => null);
  const answer = res?.ok ? (await res.text()).trim().slice(0, 64) : "FAILURE";
  return new Response(answer, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
