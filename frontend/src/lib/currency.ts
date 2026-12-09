import "server-only";
import type { Locale } from "@/i18n/config";
import { odoo, odooConfigured } from "./odoo";

// Exchange rates of the dirham (Bank Al-Maghrib), served by the algharb_currency_ma addon (methods on res.currency).

const MODEL = "res.currency";
export type RateSource = "bam" | "manual" | "other" | false;
export type CurrencyRow = {
  code: string; name: string; symbol: string; active: boolean; rate: number | null; date: string | false;
  source: RateSource; previous: number | null; change: number | null;
};
export type FetchStatus = { at?: string; ok?: boolean; reason?: "refused" | "unreachable"; message?: string; date?: string; updated?: number; missing?: string[] };
export type FxOverview = {
  source: "odoo" | "demo"; company_currency: string; currencies: CurrencyRow[]; available: { code: string; name: string }[];
  today: string; expected_date: string; stale: string[]; api_configured: boolean; last_fetch: FetchStatus; can_manage: boolean;
};
export type FxHistory = CurrencyRow & { history: { date: string; rate: number; source: RateSource }[] };

export async function getFxOverview(locale: Locale, key: string | null): Promise<FxOverview> {
  if (!odooConfigured() || !key) return DEMO;
  return { source: "odoo", ...(await odoo<Omit<FxOverview, "source">>(key, MODEL, "algharb_fx_overview", {}, locale)) };
}

export async function getFxHistory(locale: Locale, key: string | null, code: string): Promise<FxHistory | null> {
  if (!odooConfigured() || !key) {
    const row = DEMO.currencies.find((c) => c.code === code);
    return row ? { ...row, history: [{ date: row.date || DEMO.today, rate: row.rate ?? 0, source: row.source }] } : null;
  }
  return odoo<FxHistory>(key, MODEL, "algharb_fx_history", { code }, locale);
}

/** Currencies a new invoice may be issued in, with today's rate; dirhams only when exchange rates are unavailable. */
export async function invoiceCurrencies(locale: Locale, key: string | null): Promise<{ code: string; rate: number | null; date: string | false }[]> {
  try {
    const data = await getFxOverview(locale, key);
    return data.currencies.map((c) => ({ code: c.code, rate: c.rate, date: c.date }));
  } catch {
    return [];
  }
}

const DEMO: FxOverview = {
  source: "demo", company_currency: "MAD", today: "2026-12-09", expected_date: "2026-12-09", stale: ["USD"],
  api_configured: false, last_fetch: {}, can_manage: true,
  currencies: [
    { code: "EUR", name: "Euro", symbol: "€", active: true, rate: 10.7542, date: "2026-12-09", source: "bam", previous: 10.7311, change: 0.22 },
    { code: "USD", name: "US Dollar", symbol: "$", active: true, rate: 9.2531, date: "2026-12-08", source: "manual", previous: null, change: null },
  ],
  available: [{ code: "GBP", name: "British Pound" }, { code: "CHF", name: "Swiss Franc" }],
};
