import "server-only";
import type { Locale } from "@/i18n/config";

// Server-side client for Odoo 19's JSON-2 API (POST /json/2/<model>/<method>).
// Every call runs as the signed-in user, with that user's own short-lived key.

const odooLang: Record<Locale, string> = { ar: "ar_001", fr: "fr_FR", en: "en_US" };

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

export function dbHeader(): Record<string, string> {
  return process.env.ODOO_DB ? { "X-Odoo-Database": process.env.ODOO_DB } : {};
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
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...dbHeader() },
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
