import { isLocale } from "@/i18n/config";
import { crewCall } from "@/lib/bus";
import { crewParams, isCrewOp, validCrewToken } from "@/lib/bus-types";
import { requestOrigin } from "@/lib/client-ip";
import { takeBusSlot } from "@/lib/rate-limit";

// The crew's phone page (/[lang]/bus/[token]) calls this: start a trip, send the bus's position, tick pupils.
// No session: the bus's secret link is the key, checked by Odoo.
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  const { op, token, lang } = body;
  if (!isCrewOp(op) || op === "info" || !validCrewToken(token)) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const link: string = token;
  const params = crewParams(op, body);
  if (!params) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const { ip } = await requestOrigin();
  if (!takeBusSlot(link, ip)) return Response.json({ ok: false, error: "busy" }, { status: 429 });
  const reply = await crewCall(op, link, params, typeof lang === "string" && isLocale(lang) ? lang : "fr");
  if (!reply) return Response.json({ ok: false, error: "unavailable" }, { status: 502 });
  return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
}
