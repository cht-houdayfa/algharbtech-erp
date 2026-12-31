import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getAdvance, getPaymentJournals } from "@/lib/payroll";
import { monthLabel } from "@/lib/payroll-query";
import { requireSession } from "@/lib/session";
import { guarded } from "../../guard";
import { ExtraDoneBanner, InstallmentForm, PayAdvanceForm, SmallAction } from "../../more-forms";

type Params = Promise<{ id: string }>;

export default async function AdvancePage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll/advances">
      <PayrollTabs dict={dict} locale={locale} active="advances" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <AdvanceView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function AdvanceView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const p = dict.payroll, x = dict.payrollExtra;
  const id = Number((await params).id);
  const key = odooConfigured() ? (await requireSession(locale)).key : null;
  const res = await guarded(locale, p.noAccess, () => (Number.isInteger(id) && id > 0 ? getAdvance(locale, key, id) : Promise.resolve(null)));
  if ("denied" in res) return res.denied;
  const a = res.data;
  const journals = a && !a.paid_entry && a.state === "running" ? await getPaymentJournals(locale, key) : [];
  const back = <Link href={`/${locale}/payroll/advances`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{x.advances.back}</Link>;
  if (!a) return <>{back}<Card><p className="py-6 text-center text-sm text-ink-500">{x.advances.notFound}</p></Card></>;
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const month = (iso: string) => monthLabel({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) }, locale);
  const facts: [string, ReactNode][] = [
    [x.advanceForm.date, formatDate(a.date, locale)],
    [x.advanceForm.amount, money(a.amount)],
    [x.advanceForm.installment, money(a.installment)],
    [x.advances.repaid, money(a.repaid)],
    [x.advances.remaining, money(a.remaining)],
    [x.advances.paidBy, a.paid_entry ? <bdi dir="ltr">{a.paid_entry}</bdi> : x.advances.notPaid],
  ];
  return (
    <>
      {back}
      <Suspense><ExtraDoneBanner x={x} /></Suspense>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card>
            <h1 className="text-2xl font-bold">
              {x.advanceKinds[a.kind]} · <Link href={`/${locale}/payroll/employees/${a.employee_id}`} className="hover:underline"><bdi>{a.employee}</bdi></Link>
            </h1>
            <p className="mt-2 flex gap-2">
              <Badge tone={a.state === "done" ? "success" : "brand"}>{x.advances.statuses[a.state]}</Badge>
              {a.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
            </p>
            {a.note && <p className="mt-3 text-sm text-ink-700">{a.note}</p>}
            <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label}><dt className="text-xs text-ink-500">{label}</dt><dd className="mt-0.5 font-medium tabular-nums">{value}</dd></div>
              ))}
            </dl>
          </Card>
          <Card>
            <h2 className="mb-3 text-lg font-semibold">{x.advances.schedule}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>
                  {a.schedule.map((r) => (
                    <tr key={r.month} className="border-t border-sand-200 first:border-0">
                      <td className="py-2 capitalize">
                        {r.payslip_id ? <Link href={`/${locale}/payroll/${r.payslip_id}`} className="text-brand-700 hover:underline">{month(r.month)}</Link> : month(r.month)}
                      </td>
                      <td className="py-2 text-end"><Badge tone={r.state === "done" ? "success" : r.state === "draft" ? "warning" : "neutral"}>{x.advances.scheduleStates[r.state]}</Badge></td>
                      <td className="py-2 text-end tabular-nums">{money(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-ink-500">{x.advances.scheduleHelp}</p>
          </Card>
        </div>
        {a.state === "running" && (
          <Card>
            <div className="flex flex-col gap-5">
              {journals.length > 0 && <PayAdvanceForm p={p} x={x} locale={locale} advance={a.id} journals={journals} />}
              <InstallmentForm p={p} x={x} locale={locale} advance={a.id} installment={a.installment} />
              {a.repaid === 0 && !a.paid_entry && (
                <SmallAction p={p} locale={locale} kind="deleteAdvance" hidden={{ advance: a.id }} label={x.advances.delete}
                  confirm={x.advances.deleteConfirm} danger />
              )}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
