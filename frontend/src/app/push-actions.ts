"use server";

import { isLocale, type Locale } from "@/i18n/config";
import { odoo, odooConfigured, OdooError } from "@/lib/odoo";
import { getSession } from "@/lib/session";

// Notifications on this device for the signed-in user (Odoo keeps the device under their account).

export type PushSubscriptionJson = { endpoint?: string; expirationTime?: number | null; keys?: Record<string, string> };
export type PushResult = { ok: boolean; error?: string };

async function call<T>(method: string, params: Record<string, unknown>, lang: string): Promise<T> {
  const session = await getSession();
  if (!session || !odooConfigured()) throw new OdooError("unavailable", 401);
  return odoo<T>(session.key, "res.users", method, params, isLocale(lang) ? (lang as Locale) : undefined);
}

function failed(e: unknown): PushResult {
  return { ok: false, error: e instanceof OdooError && e.status !== 401 ? e.message : undefined };
}

/** The key the browser subscribes with (null when not signed in). */
export async function pushKey(lang: string): Promise<string | null> {
  try {
    return (await call<{ key: string }>("algharb_push_key", {}, lang)).key;
  } catch {
    return null;
  }
}

export async function pushSubscribe(lang: string, sub: PushSubscriptionJson, previous?: string): Promise<PushResult> {
  try {
    await call("algharb_push_subscribe", {
      endpoint: String(sub.endpoint ?? ""),
      keys: { p256dh: String(sub.keys?.p256dh ?? ""), auth: String(sub.keys?.auth ?? "") },
      expiration: typeof sub.expirationTime === "number" ? sub.expirationTime - Date.now() : null,
      previous: previous ?? null,
    }, lang);
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}

export async function pushUnsubscribe(lang: string, endpoint: string): Promise<PushResult> {
  try {
    await call("algharb_push_unsubscribe", { endpoint: String(endpoint) }, lang);
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}

export async function pushTest(lang: string): Promise<PushResult> {
  try {
    await call("algharb_push_test", {}, lang);
    return { ok: true };
  } catch (e) {
    return failed(e);
  }
}
