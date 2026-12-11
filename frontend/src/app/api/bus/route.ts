import { isLocale } from "@/i18n/config";
import { crewCall, crewPair } from "@/lib/bus";
import { crewParams, isCrewOp, validCrewToken, validPairingCode } from "@/lib/bus-types";
import { requestOrigin } from "@/lib/client-ip";
import { takeBusSlot } from "@/lib/rate-limit";

// The crew's phone page (/[lang]/bus/[token]) and the crew app call this: start a trip, send the bus's position, tick
// pupils. No session: the bus's secret link (or the app's own key, got by pairing) is the key, checked by Odoo.
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  const { op, token, lang } = body;
  const locale = typeof lang === "string" && isLocale(lang) ? lang : "fr";
  if (op === "pair") {
    const { code, name, platform } = body;
    if (!validPairingCode(code)) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
    const { ip } = await requestOrigin();
    if (!takeBusSlot(`pair:${ip ?? "?"}`, ip)) return Response.json({ ok: false, error: "busy" }, { status: 429 });
    const reply = await crewPair(code, typeof name === "string" ? name.slice(0, 60) : "",
      typeof platform === "string" ? platform.slice(0, 30) : "", locale);
    if (!reply) return Response.json({ ok: false, error: "unavailable" }, { status: 502 });
    return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
  }
  if (!isCrewOp(op) || !validCrewToken(token)) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const link: string = token;
  const params = crewParams(op, body);
  if (!params) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  const { ip } = await requestOrigin();
  if (!takeBusSlot(link, ip)) return Response.json({ ok: false, error: "busy" }, { status: 429 });
  const reply = await crewCall(op, link, params, locale);
  if (!reply) return Response.json({ ok: false, error: "unavailable" }, { status: 502 });
  return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
}
