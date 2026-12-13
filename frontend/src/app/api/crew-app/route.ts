import { loginWithOdoo, revokeKey, verifyTotp, type LoginResult } from "@/lib/auth";
import { requestOrigin } from "@/lib/client-ip";
import { lockedFor, recordFailure, recordSuccess } from "@/lib/rate-limit";
import { bearerSession, seal, unseal, type PendingLogin } from "@/lib/session";

// Sign-in of the crew app (a bus driver's or attendant's phone). The app is not a browser: instead of a cookie it
// keeps the sealed session and sends it as a Bearer token to /api/bus. Only bus crew get in, for 30 days; the school
// signs a phone out by closing the crew member's sessions.
const reply = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function finish(result: LoginResult, login: string, ip: string | null, step: "password" | "totp") {
  if ("session" in result) {
    if (result.session.area !== "crew") {
      await revokeKey(result.session).catch(() => undefined);
      return reply({ ok: false, error: "notCrew" });
    }
    recordSuccess(login);
    const { name, company, expires } = result.session;
    return reply({ ok: true, token: seal(result.session), name, company: company ?? "", expires });
  }
  if ("totp" in result) {
    const expires = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    return reply({ ok: false, step: "totp", pending: seal({ odooCookie: result.totp.odooCookie, login, expires }) });
  }
  if (result.error === "invalid") recordFailure(login, ip);
  return reply({ ok: false, error: result.error === "invalid" && step === "totp" ? "invalidCode" : result.error });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return reply({ ok: false, error: "invalid" }, 400);
  }
  const origin = await requestOrigin();
  const str = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");

  if (body.action === "logout") {
    const session = bearerSession(request);
    if (session) await revokeKey(session).catch(() => undefined); // the key also expires on its own
    return reply({ ok: true });
  }

  if (body.action === "totp") {
    const pending = unseal<PendingLogin>(str("pending"));
    if (!pending) return reply({ ok: false, error: "expired" });
    const wait = lockedFor(pending.login, origin.ip);
    if (wait) return reply({ ok: false, error: "locked", minutes: wait });
    const code = str("code").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return reply({ ok: false, error: "invalidCode" });
    return finish(await verifyTotp(pending.odooCookie, code, origin, true), pending.login, origin.ip, "totp");
  }

  if (body.action === "login") {
    const login = str("login").trim().slice(0, 200);
    const password = str("password").slice(0, 500);
    if (!login || !password) return reply({ ok: false, error: "missing" });
    const wait = lockedFor(login, origin.ip);
    if (wait) return reply({ ok: false, error: "locked", minutes: wait });
    return finish(await loginWithOdoo(login, password, origin, true), login, origin.ip, "password");
  }
  return reply({ ok: false, error: "invalid" }, 400);
}
