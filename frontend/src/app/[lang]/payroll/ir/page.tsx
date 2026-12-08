import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getIrOverview } from "@/lib/declarations";
import { declarationYears } from "@/lib/declarations-query";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DoneBanner } from "../declaration-feedback";
import { PrepareForm } from "./ir-forms";
import { IrState, MissingDeclarant } from "./ir-shared";

export default async function IrPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.declarations;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll">
      <PayrollTabs dict={dict} locale={locale} active="ir" />
      <h1 className="text-2xl font-bold">{t.ir.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.ir.intro}</p>
      <Suspense><DoneBanner texts={t.done} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <IrList dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function IrList({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.declarations;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getIrOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.payroll.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;

  return (
    <div className="flex flex-col gap-6">
      <MissingDeclarant t={t} locale={locale} missing={data.missing} />
      <Card>
        <h2 className="mb-3 font-semibold">{t.ir.prepareTitle}</h2>
        <PrepareForm t={t} locale={locale} years={declarationYears(new Date(data.suggested_year + 1, 0, 1))}
          selected={data.suggested_year} label={t.ir.prepare} />
        <p className="mt-2 text-xs text-ink-500">{t.ir.prepareHelp}</p>
      </Card>

      <Card className="p-0">
        {data.declarations.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.ir.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.ir.year}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.employees}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.ir.taxable}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.ir.withheld}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.deadlineCol}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.declarations.map((r) => (
                  <tr key={r.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/payroll/ir/${r.id}`} className="font-semibold tabular-nums text-brand-700 hover:underline">{r.year}</Link>
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{r.employee_count}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.total_taxable)}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(r.total_ir)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(r.deadline, locale)}</td>
                    <td className="px-4 py-3"><IrState t={t} state={r.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">{t.ir.disclaimer}</p>
    </div>
  );
}
