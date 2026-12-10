import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getAdvances, getPaymentJournals, getPayrollEmployees } from "@/lib/payroll";
import { requireSession } from "@/lib/session";
import { guarded } from "../guard";
import { AdvanceForm, ExtraDoneBanner } from "../more-forms";

type Search = Promise<Record<string, string | string[] | undefined>>;
const STATUSES = ["running", "done", "all"] as const;

export default async function AdvancesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const x = dict.payrollExtra;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll/advances">
      <PayrollTabs dict={dict} locale={locale} active="advances" />
      <h1 className="text-2xl font-bold">{x.advances.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{x.advances.intro}</p>
      <Suspense><ExtraDoneBanner x={x} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <AdvancesView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function AdvancesView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const p = dict.payroll, x = dict.payrollExtra;
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status) ?? "running";
  const employeeParam = Number(sp.employee);
  const key = odooConfigured() ? (await requireSession(locale)).key : null;
  const res = await guarded(locale, p.noAccess, () => Promise.all([
    getAdvances(locale, key, status), getPayrollEmployees(locale, key), getPaymentJournals(locale, key),
  ]));
  if ("denied" in res) return res.denied;
  const [list, employees, journals] = res.data;
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <div className="grid gap-4 sm:grid-cols-3">
          {([[x.advances.outstanding, list.totals.remaining], [x.advances.monthly, list.totals.monthly]] as const).map(([label, n]) => (
            <Card key={label}><p className="text-xs text-ink-500">{label}</p><p className="mt-1 text-xl font-bold tabular-nums">{money(n)}</p></Card>
          ))}
          <Card><p className="text-xs text-ink-500">{x.advances.running}</p><p className="mt-1 text-xl font-bold tabular-nums">{list.totals.count}</p></Card>
        </div>
        <Card>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <nav className="flex w-fit gap-1 rounded-xl bg-sand-100 p-1 text-sm">
              {STATUSES.map((s) => (
                <Link key={s} href={`/${locale}/payroll/advances?status=${s}`} aria-current={status === s ? "page" : undefined}
                  className={`rounded-lg px-3 py-1 font-semibold ${status === s ? "bg-white shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                  {x.advances.statuses[s]}
                </Link>
              ))}
            </nav>
            {list.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
          </div>
          {list.rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-500">{x.advances.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr>
                    <th className="py-2 text-start font-medium">{x.advanceForm.employee}</th>
                    <th className="py-2 text-start font-medium">{x.advanceForm.date}</th>
                    <th className="py-2 text-end font-medium">{x.advanceForm.amount}</th>
                    <th className="py-2 text-end font-medium">{x.advanceForm.installment}</th>
                    <th className="py-2 text-end font-medium">{x.advances.remaining}</th>
                    <th className="py-2 text-end font-medium">{p.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.rows.map((a) => (
                    <tr key={a.id} className="border-t border-sand-200">
                      <td className="py-2.5">
                        <Link href={`/${locale}/payroll/advances/${a.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{a.employee}</bdi></Link>
                        <p className="text-xs text-ink-500">{x.advanceKinds[a.kind]}</p>
                      </td>
                      <td className="py-2.5">{formatDate(a.date, locale)}</td>
                      <td className="py-2.5 text-end tabular-nums">{money(a.amount)}</td>
                      <td className="py-2.5 text-end tabular-nums">{money(a.installment)}</td>
                      <td className="py-2.5 text-end font-semibold tabular-nums">{money(a.remaining)}</td>
                      <td className="py-2.5 text-end">
                        <Badge tone={a.state === "done" ? "success" : "brand"}>{x.advances.statuses[a.state]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      <Card>
        <AdvanceForm p={p} x={x} locale={locale} employees={employees} journals={journals} canPay={list.can_pay} today={today}
          employee={Number.isInteger(employeeParam) && employeeParam > 0 ? employeeParam : undefined} />
      </Card>
    </div>
  );
}
