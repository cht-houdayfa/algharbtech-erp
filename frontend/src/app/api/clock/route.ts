import { isLocale } from "@/i18n/config";
import { odoo, OdooError } from "@/lib/odoo";
import { takeBusSlot } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";

// The phone clock page (/[lang]/clock). Every call runs with the employee's own key: Odoo only lets it act for them.
const OPS = {
  consent: { method: "algharb_consent", params: [] },
  punch: { method: "algharb_punch", params: ["phone_id", "lat", "lon", "accuracy"] },
  request: { method: "algharb_request", params: ["date", "time", "direction", "reason"] },
} as const;

export async function POST(request: Request) {
  // The session cookie is SameSite=Lax and the body must be JSON: another site cannot post here for the user.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return Response.json({ ok: false, error: "invalid" }, { status: 415 });
  const session = await getSession();
  if (!session) return Response.json({ ok: false, error: "session" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const op = body && typeof body.op === "string" && Object.hasOwn(OPS, body.op) ? OPS[body.op as keyof typeof OPS] : null;
  if (!body || !op) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  if (!takeBusSlot(session.uid)) return Response.json({ ok: false, error: "busy" }, { status: 429 });
  const params = Object.fromEntries(op.params.map((name) => [name, body[name] ?? null]));
  const lang = typeof body.lang === "string" && isLocale(body.lang) ? body.lang : "fr";
  try {
    const result = await odoo<unknown>(session.key, "algharb.attendance.clock", op.method, params, lang);
    return Response.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) return Response.json({ ok: false, error: "session" }, { status: 401 });
    if (e instanceof OdooError && [400, 403, 422].includes(e.status)) return Response.json({ ok: false, error: "refused", message: e.message });
    return Response.json({ ok: false, error: "unavailable" }, { status: 502 });
  }
}
