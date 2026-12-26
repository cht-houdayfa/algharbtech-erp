import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getFxHistory, type FxHistory } from "@/lib/currency";
import { parseCurrencyCode } from "@/lib/currency-query";
import { formatDate, formatRate } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { Change, SourceBadge } from "../fx-shared";

type Params = Promise<{ code: string }>;

export default async function CurrencyHistoryPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/exchange-rates">
      <AccountingTabs dict={dict} locale={locale} active="exchangeRates" />
      <Link href={`/${locale}/exchange-rates`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.fx.back}</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <History dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function History({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.fx;
  const code = parseCurrencyCode((await params).code);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data: FxHistory | null = null;
  try {
    data = code ? await getFxHistory(locale, session?.key ?? null, code) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (!(e instanceof OdooError)) throw e;
  }
  if (!data) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;
  const rows = data.history;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card>
        <h1 className="text-2xl font-bold" dir="ltr">{data.code}</h1>
        <p className="text-sm text-ink-500">{new Intl.DisplayNames([localeMeta[locale].intl], { type: "currency" }).of(data.code) ?? data.name}</p>
        {data.rate && <p className="mt-4 text-2xl font-bold tabular-nums" dir="ltr">1 {data.code} = {formatRate(data.rate, locale)} MAD</p>}
        <p className="mt-1 flex items-center gap-2 text-sm text-ink-500">
          {data.date && formatDate(data.date, locale)} <SourceBadge t={t} source={data.source} /> <Change value={data.change} />
        </p>
      </Card>
      <Card className="p-0 lg:col-span-2">
        <h2 className="px-5 pt-5 pb-3 font-semibold">{t.historyTitle}</h2>
        {rows.length === 0 ? <p className="px-5 pb-8 text-center text-sm text-ink-500">{t.noRate}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-y border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.date}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.rate}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.change}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.source}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const before = rows[i + 1]?.rate;
                  return (
                    <tr key={r.date} className="border-b border-sand-200 last:border-0">
                      <td className="px-4 py-2.5">{formatDate(r.date, locale)}</td>
                      <td className="px-4 py-2.5 text-end font-semibold tabular-nums"><bdi dir="ltr">{formatRate(r.rate, locale)}</bdi></td>
                      <td className="px-4 py-2.5 text-end"><Change value={before ? Math.round(((r.rate - before) / before) * 10000) / 100 : null} /></td>
                      <td className="px-4 py-2.5"><SourceBadge t={t} source={r.source} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
