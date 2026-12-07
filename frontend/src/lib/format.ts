import { localeMeta, type Locale } from "@/i18n/config";

export function formatMAD(amount: number, locale: Locale) {
  return new Intl.NumberFormat(localeMeta[locale].intl, {
    style: "currency",
    currency: "MAD",
    numberingSystem: "latn",
  }).format(amount);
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
