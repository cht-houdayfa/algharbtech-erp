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
import { getPdOverview } from "@/lib/payment-delays";
import { requireSession } from "@/lib/session";
import { DoneBanner, PrepareForm, RateForm } from "./pd-forms";
import { PdStateBadge, quarterLabel } from "./pd-shared";

export default async function PaymentDelaysPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/payment-delays">
      <AccountingTabs dict={dict} locale={locale} active="paymentDelays" />
      <h1 className="text-2xl font-bold">{dict.paymentDelays.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.paymentDelays.intro}</p>
      <Suspense><DoneBanner t={dict.paymentDelays} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <PdList dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function PdList({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.paymentDelays;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getPdOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const quarters = data.quarters.map((q) => ({ value: `${q.year}-${q.quarter}`, label: quarterLabel(t, q.year, q.quarter) }));

  return (
    <div className="flex flex-col gap-6">
      {data.can_edit && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <h2 className="mb-3 font-semibold">{t.prepareTitle}</h2>
            <PrepareForm t={t} locale={locale} quarters={quarters} label={t.compute} />
            <p className="mt-2 text-xs text-ink-500">{t.prepareHelp}</p>
          </Card>
          <Card>
            <RateForm t={t} locale={locale} rate={data.policy_rate} />
          </Card>
        </div>
      )}
      <Card className="p-0">
        {data.declarations.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.quarter}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.bills}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.paidLate}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.unpaid}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.fine}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.deadlineCol}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.declarations.map((r) => (
                  <tr key={r.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/payment-delays/${r.id}`} className="whitespace-nowrap font-semibold text-brand-700 hover:underline">
                        {quarterLabel(t, r.year, r.quarter)}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{r.line_count}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.total_paid_late)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(r.total_unpaid)}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(r.total_fine)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(r.deadline, locale)}</td>
                    <td className="px-4 py-3"><PdStateBadge t={t} state={r.state} /></td>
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
