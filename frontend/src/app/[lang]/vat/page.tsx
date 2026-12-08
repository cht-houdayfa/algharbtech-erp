import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { getVatOverview } from "@/lib/vat";
import { recentPeriods, vatPeriodKey } from "@/lib/vat-query";
import { periodLabel, StateBadge } from "./vat-shared";
import { DoneBanner, PrepareForm } from "./vat-forms";

export default async function VatPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/vat">
      <AccountingTabs dict={dict} locale={locale} active="vat" />
      <h1 className="text-2xl font-bold">{dict.vat.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.vat.intro}</p>
      <Suspense><DoneBanner t={dict.vat} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <VatView dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function VatView({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.vat;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getVatOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const quarterly = data.periodicity === "quarterly";
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const s = data.suggested;
  const suggestedRow = data.returns.find((r) => r.id === s.id);
  const periods = recentPeriods(new Date(), quarterly).map((p) => ({
    key: vatPeriodKey(p.year, p.period, quarterly), label: periodLabel(p.year, p.period, quarterly, locale, t),
  }));
  const suggestedLabel = periodLabel(s.year, s.period, quarterly, locale, t);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <p className="text-xs text-ink-500">{t.toDeclare}</p>
          <h2 className="mt-1 text-xl font-bold capitalize">{suggestedLabel}</h2>
          {suggestedRow ? (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <StateBadge t={t} state={suggestedRow.state} />
              <span>{t.deadline.replace("{date}", formatDate(suggestedRow.deadline, locale))}</span>
              <span className="font-semibold">{suggestedRow.credit > 0 ? t.creditIs : t.dueIs} {money(suggestedRow.credit > 0 ? suggestedRow.credit : suggestedRow.due)}</span>
              <Link href={`/${locale}/vat/${suggestedRow.id}`} className="font-semibold text-brand-700 hover:underline">{t.open}</Link>
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink-500">{t.notPrepared}</p>
          )}
        </Card>
        <Card>
          <p className="text-xs text-ink-500">{t.settings}</p>
          <p className="mt-1 text-sm font-semibold">{t.regimes[data.regime]}</p>
          <p className="text-sm">{t.periodicities[data.periodicity]}</p>
          <Link href={`/${locale}/settings`} className="mt-2 inline-block text-xs text-brand-700 hover:underline">{t.changeSettings}</Link>
        </Card>
      </div>

      {data.can_edit && (
        <Card>
          <h2 className="mb-3 font-semibold">{t.prepareTitle}</h2>
          <PrepareForm t={t} locale={locale} quarterly={quarterly} periods={periods}
            selected={vatPeriodKey(s.year, s.period, quarterly)} label={t.prepare} />
          <p className="mt-2 text-xs text-ink-500">{t.prepareHelp}</p>
        </Card>
      )}

      <Card className="p-0">
        {data.returns.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.period}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.collected}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.deductible}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.balance}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.deadlineCol}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.returns.map((r) => (
                  <tr key={r.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/vat/${r.id}`} className="font-semibold capitalize text-brand-700 hover:underline">
                        {periodLabel(r.year, r.period, r.periodicity === "quarterly", locale, t)}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.collected)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.deductible)}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">
                      {r.credit > 0 ? <span className="text-success-700">{t.creditShort} {money(r.credit)}</span> : money(r.due)}
                    </td>
                    <td className="px-4 py-3">{formatDate(r.deadline, locale)}</td>
                    <td className="px-4 py-3"><StateBadge t={t} state={r.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
