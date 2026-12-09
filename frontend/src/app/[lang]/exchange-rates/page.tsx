import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getFxOverview } from "@/lib/currency";
import { formatDate, formatRate } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { ActivateForm, DeactivateButton, DoneBanner, FetchButton, KeyForm, RateForm } from "./fx-forms";
import { Change, SourceBadge } from "./fx-shared";

export default async function ExchangeRatesPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/exchange-rates">
      <AccountingTabs dict={dict} locale={locale} active="exchangeRates" />
      <h1 className="text-2xl font-bold">{dict.fx.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.fx.intro}</p>
      <Suspense><DoneBanner t={dict.fx} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <FxView dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function FxView({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.fx;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getFxOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const last = data.last_fetch;
  // Currency names in the reader's language (Odoo ships them in English only).
  const names = new Intl.DisplayNames([localeMeta[locale].intl], { type: "currency" });
  const nameOf = (code: string, fallback: string) => { try { return names.of(code) ?? fallback; } catch { return fallback; } };
  const available = data.available.map((c) => ({ ...c, name: nameOf(c.code, c.name) }));
  const stale = new Set(data.stale);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 p-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5">
            <h2 className="font-semibold">{t.ratesTitle}</h2>
            <p className="text-sm text-ink-500">{t.expected.replace("{date}", formatDate(data.expected_date, locale))}</p>
          </div>
          <p className="px-5 pb-3 text-xs text-ink-500">{t.ratesHelp}</p>
          {data.currencies.length === 0 ? <p className="px-5 pb-8 text-center text-sm text-ink-500">{t.empty}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-y border-sand-200">
                    <th className="px-4 py-3 text-start font-medium">{t.currency}</th>
                    <th className="px-4 py-3 text-end font-medium">{t.rate}</th>
                    <th className="px-4 py-3 text-start font-medium">{t.date}</th>
                    <th className="px-4 py-3 text-end font-medium">{t.change}</th>
                    {data.can_manage && <th className="px-4 py-3 text-start font-medium">{t.manual}</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.currencies.map((c) => (
                    <tr key={c.code} className="border-b border-sand-200 align-top last:border-0">
                      <td className="px-4 py-3">
                        <Link href={`/${locale}/exchange-rates/${c.code}`} className="font-semibold text-brand-700 hover:underline" dir="ltr">{c.code}</Link>
                        <span className="block text-xs text-ink-500">{nameOf(c.code, c.name)}</span>
                        {data.can_manage && <DeactivateButton t={t} locale={locale} code={c.code} />}
                      </td>
                      <td className="px-4 py-3 text-end">
                        {c.rate ? <span className="font-semibold tabular-nums" dir="ltr">{formatRate(c.rate, locale)} MAD</span> : <span className="text-warning-700">{t.noRate}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {c.date && <span className="whitespace-nowrap">{formatDate(c.date, locale)}</span>}
                          <SourceBadge t={t} source={c.source} />
                        </span>
                        {stale.has(c.code) && <span className="mt-1 block"><Badge tone="warning">{t.stale}</Badge></span>}
                      </td>
                      <td className="px-4 py-3 text-end"><Change value={c.change} /></td>
                      {data.can_manage && <td className="px-4 py-3"><RateForm t={t} locale={locale} code={c.code} today={data.today} current={c.rate ? formatRate(c.rate, locale) : undefined} /></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.can_manage && available.length > 0 && (
            <div className="border-t border-sand-200 px-5 py-4"><ActivateForm t={t} locale={locale} available={available} /></div>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-1 font-semibold">{t.bamTitle}</h2>
            <p className="mb-3 text-xs text-ink-500">{t.bamHelp}</p>
            <p className="mb-3 text-sm">
              {data.api_configured ? <Badge tone="success">{t.autoOn}</Badge> : <Badge tone="warning">{t.autoOff}</Badge>}
            </p>
            {last.at && (
              <p className={`mb-3 rounded-xl px-3 py-2 text-xs ${last.ok ? "bg-sand-100" : "bg-warning-100 text-warning-700"}`}>
                {last.ok
                  ? t.lastOk.replace("{date}", formatDate(last.date ?? last.at.slice(0, 10), locale)).replace("{n}", String(last.updated ?? 0))
                  : `${t.lastFailed} ${last.reason ? t.fetchErrors[last.reason] : (last.message ?? "")}`}
                {last.ok && last.missing && last.missing.length > 0 && <span className="block">{t.missing.replace("{codes}", last.missing.join(", "))}</span>}
              </p>
            )}
            {data.can_manage && data.api_configured && <FetchButton t={t} locale={locale} />}
          </Card>
          {data.can_manage && (
            <Card><KeyForm t={t} locale={locale} configured={data.api_configured} /></Card>
          )}
          <p className="text-xs text-ink-500">{t.disclaimer}</p>
        </div>
      </div>
    </div>
  );
}
