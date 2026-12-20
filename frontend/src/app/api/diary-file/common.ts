import "server-only";
import { isLocale, type Locale } from "@/i18n/config";
import { odoo, odooConfigured, OdooError } from "@/lib/odoo";
import { getSession } from "@/lib/session";

/** A JSON answer, never cached. */
export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

/** Writes must come from this site's own pages (the session cookie alone is not enough). */
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return Boolean(origin && host && new URL(origin).host === host);
  } catch {
    return false;
  }
}

export function langOf(value: unknown): Locale {
  return typeof value === "string" && isLocale(value) ? value : "fr";
}

/** Calls Odoo as the signed-in user; Odoo's own message (in the user's language) on refusal. */
export async function asUser<T>(model: string, method: string, params: Record<string, unknown>, lang: Locale):
  Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  if (!odooConfigured()) return { ok: false, status: 404, error: "Odoo is not configured." };
  const session = await getSession();
  if (!session) return { ok: false, status: 401, error: "login" };
  try {
    return { ok: true, data: await odoo<T>(session.key, model, method, params, lang) };
  } catch (e) {
    const status = e instanceof OdooError && e.status === 401 ? 401 : 400;
    return { ok: false, status, error: e instanceof Error ? e.message : "error" };
  }
}
