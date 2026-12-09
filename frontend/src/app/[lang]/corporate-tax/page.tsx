import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getIsOverview } from "@/lib/corporate-tax";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DoneBanner, PrepareForm } from "./is-forms";
import { IsStateBadge } from "./is-shared";

export default async function CorporateTaxPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/corporate-tax">
      <AccountingTabs dict={dict} locale={locale} active="corporateTax" />
      <h1 className="text-2xl font-bold">{dict.corporateTax.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.corporateTax.intro}</p>
      <Suspense><DoneBanner t={dict.corporateTax} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <IsList dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function IsList({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.corporateTax;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getIsOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const closings = data.closings.map((d) => ({ value: d, label: t.closingOn.replace("{date}", formatDate(d, locale)) }));

  return (
    <div className="flex flex-col gap-6">
      {data.can_edit && (
        <Card>
          <h2 className="mb-3 font-semibold">{t.prepareTitle}</h2>
          <PrepareForm t={t} locale={locale} closings={closings} selected={data.suggested} label={t.compute} />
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
                  <th className="px-4 py-3 text-start font-medium">{t.fiscalYear}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.accountingResult}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.taxDue}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.toPay}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.deadlineCol}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.returns.map((r) => (
                  <tr key={r.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/corporate-tax/${r.id}`} className="font-semibold text-brand-700 hover:underline">
                        {t.yearLabel.replace("{year}", String(r.year))}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.accounting_result)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">
                      {money(r.tax_due + r.css_amount)}
                      {r.cm_applies && <span className="block text-xs text-ink-500">{t.cmShort}</span>}
                    </td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(r.total_to_pay)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(r.deadline, locale)}</td>
                    <td className="px-4 py-3"><IsStateBadge t={t} state={r.state} /></td>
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
