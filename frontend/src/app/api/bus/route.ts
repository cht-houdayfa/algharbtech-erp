import { isLocale } from "@/i18n/config";
import { crewCall } from "@/lib/bus";
import { crewParams, isCrewOp } from "@/lib/bus-types";
import { OdooError } from "@/lib/odoo";
import { takeBusSlot } from "@/lib/rate-limit";
import { bearerSession, getSession } from "@/lib/session";

// The crew's area (/[lang]/crew) and the crew app call this: start a trip, send the bus's position, tick pupils.
// Only a signed-in crew member, with their own key; Odoo limits every call to their bus.
export async function POST(request: Request) {
  const session = bearerSession(request) ?? (await getSession());
  if (!session || session.area !== "crew") return Response.json({ ok: false, error: "session" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  const { op, lang } = body;
  if (!isCrewOp(op)) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const params = crewParams(op, body);
  if (!params) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  if (!takeBusSlot(session.uid)) return Response.json({ ok: false, error: "busy" }, { status: 429 });
  try {
    const result = await crewCall(session.key, op, params, typeof lang === "string" && isLocale(lang) ? lang : "fr");
    return Response.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) return Response.json({ ok: false, error: "session" }, { status: 401 });
    if (e instanceof OdooError && (e.status === 403 || e.status === 422 || e.status === 400)) {
      return Response.json({ ok: false, error: "refused", message: e.message });
    }
    return Response.json({ ok: false, error: "unavailable" }, { status: 502 });
  }
}
