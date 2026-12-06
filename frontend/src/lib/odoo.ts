import "server-only";
import type { Locale } from "@/i18n/config";

// Server-side client for Odoo 19's JSON-2 API (POST /json/2/<model>/<method>).
// The API key never reaches the browser.

const odooLang: Record<Locale, string> = { ar: "ar_001", fr: "fr_FR", en: "en_US" };

export class OdooError extends Error {}

export function odooConfigured() {
  return Boolean(process.env.ODOO_URL && process.env.ODOO_API_KEY);
}

export async function odoo<T>(
  model: string,
  method: string,
  params: Record<string, unknown> = {},
  locale?: Locale,
): Promise<T> {
  const url = process.env.ODOO_URL;
  const key = process.env.ODOO_API_KEY;
  if (!url || !key) throw new OdooError("Odoo connection is not configured (ODOO_URL, ODOO_API_KEY).");

  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  if (process.env.ODOO_DB) headers["X-Odoo-Database"] = process.env.ODOO_DB;
  const body = locale ? { ...params, context: { lang: odooLang[locale], ...(params.context as object) } } : params;

  const res = await fetch(`${url.replace(/\/$/, "")}/json/2/${model}/${method}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data && typeof data === "object" && "message" in data ? String(data.message) : res.statusText;
    throw new OdooError(message);
  }
  return data as T;
}
