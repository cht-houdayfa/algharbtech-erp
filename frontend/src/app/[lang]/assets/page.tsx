import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAssetsOverview } from "@/lib/assets";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { BookForm, DoneBanner } from "./asset-forms";
import { AssetStateBadge } from "./asset-shared";

export default async function AssetsPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/assets">
      <AccountingTabs dict={dict} locale={locale} active="assets" />
      <h1 className="text-2xl font-bold">{dict.assets.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.assets.intro}</p>
      <Suspense><DoneBanner t={dict.assets} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <AssetList dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function AssetList({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.assets;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getAssetsOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const current = data.closings.at(-1);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {([["gross", data.totals.gross], ["depreciated", data.totals.depreciated], ["net", data.totals.net]] as const).map(([k, v]) => (
          <Card key={k}>
            <p className="text-xs text-ink-500">{t.totals[k]}</p>
            <p className="mt-1 text-xl font-bold tabular-nums">{money(v)}</p>
          </Card>
        ))}
      </div>
      {data.can_manage && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <h2 className="mb-3 font-semibold">{t.bookTitle}</h2>
            <BookForm t={t} locale={locale} closings={data.closings} />
            <p className="mt-2 text-xs text-ink-500">{t.bookHelp}</p>
          </Card>
          <Card>
            <h2 className="mb-2 font-semibold">{t.addTitle}</h2>
            <p className="mb-3 text-xs text-ink-500">{t.addHelp}</p>
            <div className="flex flex-wrap gap-2">
              <Link href={`/${locale}/purchases/new`} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">{t.fromBill}</Link>
              <Link href={`/${locale}/assets/new`} className="rounded-xl bg-sand-100 px-4 py-2 text-sm font-semibold text-ink-900 hover:bg-sand-200">{t.existing}</Link>
            </div>
          </Card>
        </div>
      )}
      {current && current.car_addback > 0 && (
        <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
          {t.carAddback.replace("{amount}", formatMAD(current.car_addback, locale)).replace("{date}", formatDate(current.date, locale))
            .replace("{cap}", formatMAD(data.car_cap, locale))}
        </p>
      )}
      <Card className="p-0">
        {data.assets.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.asset}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.category}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.acquisitionDate}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.grossValue}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.depreciated}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.netValue}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.assets.map((a) => (
                  <tr key={a.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/assets/${a.id}`} className="font-semibold text-brand-700 hover:underline">{a.name}</Link>
                      <span className="block text-xs text-ink-500" dir="ltr">{a.code}</span>
                    </td>
                    <td className="px-4 py-3">{a.category}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(a.acquisition_date, locale)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(a.gross)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(a.depreciated)}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(a.net)}</td>
                    <td className="px-4 py-3"><AssetStateBadge t={t} state={a.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">{t.disclaimer}</p>
    </div>
  );
}
