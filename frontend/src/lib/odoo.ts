import "server-only";
import type { Locale } from "@/i18n/config";
import { currentDb, routeHeaders } from "./tenant";

// Server-side client for Odoo 19's JSON-2 API (POST /json/2/<model>/<method>).
// Every call runs as the signed-in user, with that user's own short-lived key.

export const odooLang: Record<Locale, string> = { ar: "ar_001", fr: "fr_FR", en: "en_US" };

export class OdooError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export function odooConfigured() {
  return Boolean(process.env.ODOO_URL);
}

export function odooUrl(path: string) {
  const url = process.env.ODOO_URL;
  if (!url) throw new OdooError("Odoo connection is not configured (ODOO_URL).");
  return `${url.replace(/\/$/, "")}${path}`;
}

/** Routes a Bearer call to this request's database (see tenant.ts). */
export async function dbHeader(): Promise<Record<string, string>> {
  return routeHeaders(await currentDb());
}

export async function odoo<T>(
  key: string,
  model: string,
  method: string,
  params: Record<string, unknown> = {},
  locale?: Locale,
): Promise<T> {
  const body = locale ? { ...params, context: { lang: odooLang[locale], ...(params.context as object) } } : params;
  const res = await fetch(odooUrl(`/json/2/${model}/${method}`), {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(await dbHeader()) },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data && typeof data === "object" && "message" in data ? String(data.message) : res.statusText;
    throw new OdooError(message, res.status);
  }
  return data as T;
}
