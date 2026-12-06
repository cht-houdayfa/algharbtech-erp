import "server-only";
import { odooUrl, OdooError } from "./odoo";
import type { Session } from "./session";

type RpcReply<T> = { result?: T; error?: { data?: { message?: string }; message?: string } };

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

export type LoginResult = { session: Session } | { error: "invalid" | "mfa" | "unavailable" };

/** Check the password with Odoo, swap the Odoo session for a short-lived key, then end that session. */
export async function loginWithOdoo(login: string, password: string): Promise<LoginResult> {
  const db = process.env.ODOO_DB;
  let auth;
  try {
    auth = await rpc<{ uid: number | null }>("/web/session/authenticate", { db, login, password });
  } catch {
    return { error: "unavailable" };
  }
  if (auth.reply.error) return { error: "invalid" };
  if (!auth.reply.result?.uid) return { error: "mfa" };

  const cookie = auth.res.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("session_id="));
  if (!cookie) return { error: "unavailable" };

  const token = await rpc<{ key: string; key_id: number; uid: number; name: string; expires: string }>(
    "/algharb/auth/token", {}, { Cookie: cookie },
  );
  await rpc("/web/session/destroy", {}, { Cookie: cookie }).catch(() => undefined);
  const t = token.reply.result;
  if (!t) return { error: "unavailable" };
  return { session: { key: t.key, keyId: t.key_id, uid: t.uid, name: t.name, expires: new Date(t.expires + "Z").toISOString() } };
}

export async function revokeKey(session: Session) {
  const { reply } = await rpc("/algharb/auth/revoke", { key_id: session.keyId }, { Authorization: `Bearer ${session.key}` });
  if (reply.error) throw new OdooError(reply.error.data?.message ?? reply.error.message ?? "revoke failed");
}
