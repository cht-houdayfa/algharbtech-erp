import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getCnssDeclarations } from "@/lib/declarations";
import { monthOf } from "@/lib/declarations-query";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { monthLabel } from "@/lib/payroll-query";
import { requireSession } from "@/lib/session";
import { DoneBanner } from "../declaration-feedback";
import { UploadForm } from "./cnss-forms";
import { CnssState } from "./cnss-shared";

export default async function CnssPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.declarations;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll">
      <PayrollTabs dict={dict} locale={locale} active="cnss" />
      <h1 className="text-2xl font-bold">{t.cnss.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.cnss.intro}</p>
      <Suspense><DoneBanner texts={t.done} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <CnssList dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function CnssList({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.declarations;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getCnssDeclarations(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.payroll.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const month = (d: string | false) => { const m = monthOf(d); return m ? monthLabel(m, locale) : "—"; };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="font-semibold">{t.cnss.uploadTitle}</h2>
        <ol className="mb-4 mt-2 list-decimal space-y-1 ps-5 text-sm text-ink-500">
          <li>{t.cnss.step1}</li>
          <li>{t.cnss.step2}</li>
          <li>{t.cnss.step3}</li>
        </ol>
        <UploadForm t={t} locale={locale} />
      </Card>

      <Card className="p-0">
        {data.rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.cnss.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.month}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.cnss.affiliate}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.employees}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.cnss.capped}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.deadlineCol}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/payroll/cnss/${r.id}`} className="font-semibold capitalize text-brand-700 hover:underline">{month(r.month)}</Link>
                    </td>
                    <td className="px-4 py-3 tabular-nums" dir="ltr">{r.affiliate}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{r.employee_count}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.total_capped)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{r.deadline ? formatDate(r.deadline, locale) : "—"}</td>
                    <td className="px-4 py-3"><CnssState t={t} row={r} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">{t.cnss.disclaimer}</p>
    </div>
  );
}
