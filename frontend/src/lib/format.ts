import { localeMeta, type Locale } from "@/i18n/config";

export function formatMAD(amount: number, locale: Locale) {
  return new Intl.NumberFormat(localeMeta[locale].intl, {
    style: "currency",
    currency: "MAD",
    numberingSystem: "latn",
  }).format(amount);
}

/** An amount in any currency (an invoice in euros, say); MAD when none is given. */
export function formatMoney(amount: number, currency: string | undefined, locale: Locale) {
  try {
    return new Intl.NumberFormat(localeMeta[locale].intl, {
      style: "currency", currency: currency || "MAD", numberingSystem: "latn",
    }).format(amount);
  } catch {
    return `${formatQty(amount, locale)} ${currency}`;
  }
}

/** An exchange rate: dirhams for one unit, with up to six decimals. */
export function formatRate(rate: number, locale: Locale) {
  return new Intl.NumberFormat(localeMeta[locale].intl, { minimumFractionDigits: 4, maximumFractionDigits: 4, numberingSystem: "latn" }).format(rate);
}

export function formatDate(iso: string, locale: Locale) {
  return new Intl.DateTimeFormat(localeMeta[locale].intl, {
    dateStyle: "medium",
    numberingSystem: "latn",
  }).format(new Date(iso));
}

export const VAT_RATES = [0.2, 0.1, 0] as const;

export function formatQty(n: number, locale: Locale) {
  return new Intl.NumberFormat(localeMeta[locale].intl, { maximumFractionDigits: 3, numberingSystem: "latn" }).format(n);
}

/** An Odoo datetime (UTC "YYYY-MM-DD HH:MM:SS") in Moroccan time, date and hour. */
export function formatDateTime(datetime: string, locale: Locale) {
  return new Intl.DateTimeFormat(localeMeta[locale].intl, {
    dateStyle: "medium", timeStyle: "short", numberingSystem: "latn", timeZone: "Africa/Casablanca",
  }).format(new Date(`${datetime.replace(" ", "T")}Z`));
}

/** A share as a percentage with one decimal, e.g. 39,3 %. */
export function formatPercent(share: number, locale: Locale) {
  return new Intl.NumberFormat(localeMeta[locale].intl, { style: "percent", maximumFractionDigits: 1, numberingSystem: "latn" }).format(share);
}
