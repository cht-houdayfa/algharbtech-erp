import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getPayrollMonth } from "@/lib/payroll";
import { monthLabel, parsePeriod, periodKey, shiftPeriod } from "@/lib/payroll-query";
import { requireSession } from "@/lib/session";
import { ActionButton, DoneBanner } from "./payroll-forms";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function PayrollPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll">
      <PayrollTabs dict={dict} locale={locale} active="payslips" />
      <h1 className="text-2xl font-bold">{dict.payroll.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.payroll.intro}</p>
      <Suspense><DoneBanner t={dict.payroll} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <MonthView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function MonthView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.payroll;
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  const key = periodKey(period);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getPayrollMonth(locale, session?.key ?? null, period);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const nav = (delta: number) => `/${locale}/payroll?period=${periodKey(shiftPeriod(period, delta))}`;
  const cards: [string, number][] = [
    [t.totals.gross, data.totals.gross],
    [t.totals.social, data.totals.cnss_employee + data.totals.amo_employee],
    [t.totals.ir, data.totals.ir],
    [t.totals.net, data.totals.net_paid],
    [t.totals.cost, data.totals.total_cost],
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Link href={nav(-1)} aria-label={t.previous} className="rounded-lg px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180">‹</Link>
          <h2 className="min-w-44 text-center text-lg font-semibold capitalize">{monthLabel(period, locale)}</h2>
          <Link href={nav(1)} aria-label={t.next} className="rounded-lg px-3 py-1.5 ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180">›</Link>
          {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {data.counts.to_create > 0 && (
            <ActionButton t={t} locale={locale} kind="generate" period={key}
              label={t.generate.replace("{n}", String(data.counts.to_create))} />
          )}
          {data.counts.draft > 0 && (
            <ActionButton t={t} locale={locale} kind="validate" period={key} variant={data.counts.to_create ? "secondary" : "primary"}
              label={t.validateAll.replace("{n}", String(data.counts.draft))} confirm={t.validateConfirm} />
          )}
          {data.can_book && data.to_book > 0 && data.counts.draft === 0 && (
            <ActionButton t={t} locale={locale} kind="book" period={key} label={t.book} />
          )}
        </div>
      </div>

      {data.missing_wage.length > 0 && (
        <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
          {t.missingWage.replace("{names}", data.missing_wage.join("، "))}{" "}
          <Link href={`/${locale}/import?kind=employees`} className="font-semibold underline">{t.importEmployees}</Link>
        </p>
      )}
      {data.entries.length > 0 && sp.done !== "booked" && (
        <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">{t.booked.replace("{names}", data.entries.join("، "))}</p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {cards.map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs text-ink-500">{label}</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{money(value)}</p>
          </Card>
        ))}
      </div>

      <Card className="p-0">
        {data.rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{data.counts.to_create ? t.emptyGenerate : t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.employee}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.gross}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.deductions}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.netPaid}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.cost}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/payroll/${row.id}`} className="font-semibold text-brand-700 hover:underline"><bdi>{row.employee}</bdi></Link>
                      {row.job && <span className="block text-xs text-ink-500"><bdi>{row.job}</bdi></span>}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(row.gross)}</td>
                    <td className="px-4 py-3 text-end tabular-nums text-ink-500">{money(row.deductions)}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{money(row.net_paid)}</td>
                    <td className="px-4 py-3 text-end tabular-nums text-ink-500">{money(row.total_cost)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={row.state === "done" ? "success" : "neutral"}>{t.states[row.state]}</Badge>
                    </td>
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
