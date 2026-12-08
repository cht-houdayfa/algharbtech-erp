import { Badge } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { VatRow } from "@/lib/vat";

export function periodLabel(year: number, period: number, quarterly: boolean, locale: Locale, t: Dictionary["vat"]) {
  if (quarterly) return t.quarter.replace("{q}", String(period)).replace("{year}", String(year));
  return new Intl.DateTimeFormat(localeMeta[locale].intl, { month: "long", year: "numeric", numberingSystem: "latn" })
    .format(new Date(year, period - 1, 1));
}

export function StateBadge({ t, state }: { t: Dictionary["vat"]; state: VatRow["state"] }) {
  return <Badge tone={state === "done" ? "success" : state === "computed" ? "brand" : "neutral"}>{t.states[state]}</Badge>;
}
