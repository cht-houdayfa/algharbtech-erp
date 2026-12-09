import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAsset } from "@/lib/assets";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DisposeForm, DoneBanner, EditScheduleForm } from "../asset-forms";
import { AssetStateBadge } from "../asset-shared";

export default async function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/assets">
      <AccountingTabs dict={dict} locale={locale} active="assets" />
      <Link href={`/${locale}/assets`} className="text-sm text-brand-700 hover:underline">{dict.assets.back}</Link>
      <Suspense><DoneBanner t={dict.assets} /></Suspense>
      <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Promise<{ id: string }> }) {
  await connection();
  const t = dict.assets;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const session = odooConfigured() ? await requireSession(locale) : null;
  let a;
  try {
    a = await getAsset(locale, session?.key ?? null, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="mt-4 bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  if (!a) notFound();
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  const facts: [string, React.ReactNode][] = [
    [t.category, a.category],
    [t.acquisitionDate, formatDate(a.acquisition_date, locale)],
    [t.startDate, formatDate(a.start_date, locale)],
    [t.method, `${t.methods[a.method]} · ${t.yearsCount.replace("{years}", String(a.years))}`],
    [t.grossValue, money(a.gross)],
    [t.depreciated, money(a.depreciated)],
    [t.netValue, money(a.net)],
  ];
  if (a.partner) facts.push([t.supplier, a.partner]);
  if (a.bill) facts.push([t.bill, <Link key="bill" href={`/${locale}/purchases/${a.bill.id}`} className="text-brand-700 hover:underline" dir="ltr">{a.bill.name}</Link>]);
  if (a.opening_date) facts.push([t.openingDepreciation, <span key="o">{money(a.opening_depreciation)} · {formatDate(a.opening_date, locale)}</span>]);
  const showAddback = a.passenger_car && a.lines.some((l) => l.non_deductible > 0);

  return (
    <div className="mt-2 flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{a.name}</h1>
        <span className="text-sm text-ink-500" dir="ltr">{a.code}</span>
        <AssetStateBadge t={t} state={a.state} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 border-b border-sand-100 pb-2">
                <dt className="text-ink-500">{label}</dt><dd className="text-end font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {a.passenger_car && <p className="mt-3 text-xs text-ink-500">{t.carNote.replace("{cap}", formatMAD(a.car_cap, locale))}</p>}
        </Card>
        <div className="flex flex-col gap-6">
          {a.editable && (
            <Card>
              <h2 className="mb-3 font-semibold">{t.scheduleTitle}</h2>
              <EditScheduleForm t={t} locale={locale} id={a.id} years={a.years} method={a.method} degressiveAllowed={a.degressive_allowed} />
            </Card>
          )}
          {a.can_manage && a.state !== "disposed" && (
            <Card>
              <h2 className="mb-1 font-semibold">{t.disposeTitle}</h2>
              <p className="mb-3 text-xs text-ink-500">{t.disposeHelp}</p>
              <DisposeForm t={t} locale={locale} id={a.id} today={today} />
            </Card>
          )}
          {a.disposal && (
            <Card>
              <h2 className="mb-2 font-semibold">{t.disposedTitle}</h2>
              <p className="text-sm">
                {t.disposedOn.replace("{date}", formatDate(a.disposal.date, locale))}
                {a.disposal.price > 0 && <> · {t.salePrice} {money(a.disposal.price)}</>}
              </p>
              {a.disposal.move && <p className="mt-1 text-xs text-ink-500" dir="ltr">{a.disposal.move.name}</p>}
            </Card>
          )}
        </div>
      </div>
      <Card className="p-0">
        <h2 className="px-5 pt-4 font-semibold">{t.board}</h2>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-sm">
            <thead className="text-xs text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="px-4 py-3 text-start font-medium">{t.periodEnd}</th>
                <th className="px-4 py-3 text-end font-medium">{t.months}</th>
                <th className="px-4 py-3 text-end font-medium">{t.charge}</th>
                <th className="px-4 py-3 text-end font-medium">{t.cumulative}</th>
                <th className="px-4 py-3 text-end font-medium">{t.netValue}</th>
                {showAddback && <th className="px-4 py-3 text-end font-medium">{t.nonDeductible}</th>}
                <th className="px-4 py-3 text-start font-medium">{t.entry}</th>
              </tr>
            </thead>
            <tbody>
              {a.lines.map((l) => (
                <tr key={l.date} className={`border-b border-sand-200 last:border-0 ${l.move ? "" : "text-ink-500"}`}>
                  <td className="whitespace-nowrap px-4 py-3">{formatDate(l.date, locale)}</td>
                  <td className="px-4 py-3 text-end tabular-nums">{l.months}</td>
                  <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(l.amount)}</td>
                  <td className="px-4 py-3 text-end tabular-nums">{money(l.cumulative)}</td>
                  <td className="px-4 py-3 text-end tabular-nums">{money(l.net)}</td>
                  {showAddback && <td className="px-4 py-3 text-end tabular-nums">{money(l.non_deductible)}</td>}
                  <td className="px-4 py-3">{l.move ? <span dir="ltr">{l.move.name}</span> : <span className="text-xs">{t.planned}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-ink-500">{t.disclaimer}</p>
    </div>
  );
}
