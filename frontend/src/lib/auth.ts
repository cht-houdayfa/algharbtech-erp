import "server-only";
import { odooUrl, OdooError } from "./odoo";
import type { Session } from "./session";

type RpcReply<T> = { result?: T; error?: { data?: { message?: string }; message?: string } };

/** Who is logging in, as Odoo should see it (Odoo runs with --proxy-mode behind us). */
export type Origin = { ip: string | null; host: string | null; proto: string };

function forwarded(origin?: Origin): Record<string, string> {
  if (!origin?.ip || !origin.host) return {};
  return { "X-Forwarded-For": origin.ip, "X-Forwarded-Host": origin.host, "X-Forwarded-Proto": origin.proto };
}

// No X-Odoo-Database header here: Odoo makes such requests stateless and would not
// return a session cookie. The database goes in the authenticate params instead.
async function rpc<T>(path: string, params: object, headers: Record<string, string> = {}) {
  const res = await fetch(odooUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params }),
    cache: "no-store",
  });
  const reply = (await res.json().catch(() => ({}))) as RpcReply<T>;
  return { res, reply };
}

const sessionCookie = (res: Response) =>
  res.headers.getSetCookie().map((c) => c.split(";")[0]).findLast((c) => c.startsWith("session_id="));

export type LoginResult =
  | { session: Session }
  | { totp: { odooCookie: string } }
  | { error: "invalid" | "unavailable" };

type Token = { key: string; key_id: number; uid: number; name: string; expires: string };

/** Swap a fully authenticated Odoo session for a short-lived key, then end that session. */
async function issueKey(odooCookie: string, origin?: Origin): Promise<LoginResult> {
  const headers = { Cookie: odooCookie, ...forwarded(origin) };
  const token = await rpc<Token>("/algharb/auth/token", {}, headers);
  await rpc("/web/session/destroy", {}, headers).catch(() => undefined);
  const t = token.reply.result;
  if (!t) return { error: "unavailable" };
  return { session: { key: t.key, keyId: t.key_id, uid: t.uid, name: t.name, expires: new Date(t.expires + "Z").toISOString() } };
}

/** Step 1: check the password with Odoo. Users with two-factor get a pending session for step 2. */
export async function loginWithOdoo(login: string, password: string, origin?: Origin): Promise<LoginResult> {
  let auth;
  try {
    auth = await rpc<{ uid: number | null }>(
      "/web/session/authenticate", { db: process.env.ODOO_DB, login, password }, forwarded(origin),
    );
  } catch {
    return { error: "unavailable" };
  }
  if (auth.reply.error) return { error: "invalid" };
  const cookie = sessionCookie(auth.res);
  if (!cookie) return { error: "unavailable" };
  if (!auth.reply.result?.uid) return { totp: { odooCookie: cookie } };
  return issueKey(cookie, origin);
}

/** Step 2 (two-factor users only): check the authenticator code on the pending Odoo session. */
export async function verifyTotp(odooCookie: string, code: string, origin?: Origin): Promise<LoginResult> {
  let check;
  try {
    check = await rpc<{ ok: boolean; error?: string }>(
      "/algharb/auth/totp", { code }, { Cookie: odooCookie, ...forwarded(origin) },
    );
  } catch {
    return { error: "unavailable" };
  }
  if (!check.reply.result?.ok) return { error: "invalid" };
  // Odoo rotates the session id when the login completes.
  return issueKey(sessionCookie(check.res) ?? odooCookie, origin);
}

export async function revokeKey(session: Session) {
  const { reply } = await rpc("/algharb/auth/revoke", { key_id: session.keyId }, { Authorization: `Bearer ${session.key}` });
  if (reply.error) throw new OdooError(reply.error.data?.message ?? reply.error.message ?? "revoke failed");
}
