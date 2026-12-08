import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getPayslip, type SlipDetail } from "@/lib/payroll";
import { monthLabel } from "@/lib/payroll-query";
import { requireSession } from "@/lib/session";
import { ActionButton, DoneBanner } from "../payroll-forms";
import { SlipForm } from "../slip-form";

type Params = Promise<{ id: string }>;

export default async function PayslipPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll">
      <PayrollTabs dict={dict} locale={locale} active="payslips" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <SlipView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function SlipView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.payroll;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let slip: SlipDetail | null;
  try {
    slip = Number.isInteger(id) && id > 0 ? await getPayslip(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) slip = null;
    else throw e;
  }
  if (!slip) {
    return (
      <>
        <Link href={`/${locale}/payroll`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{t.back}</Link>
        <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>
      </>
    );
  }

  const [year, month] = slip.date_from.split("-").map(Number);
  const period = `${year}-${String(month).padStart(2, "0")}`;
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const a = slip.amounts;
  const facts: [string, ReactNode][] = [
    [t.period, `${formatDate(slip.date_from, locale)} – ${formatDate(slip.date_to, locale)}`],
    [t.job, slip.job || "—"],
    [t.department, slip.department || "—"],
    [t.cin, slip.cin ? <bdi dir="ltr">{slip.cin}</bdi> : "—"],
    [t.cnss, slip.cnss_number ? <bdi dir="ltr">{slip.cnss_number}</bdi> : "—"],
    [t.seniority, `${Math.round(slip.seniority_rate * 100)} %`],
  ];
  const earnings: [string, number][] = [
    [t.inputs.base_salary, slip.inputs.base_salary],
    [t.amounts.seniority_amount, a.seniority_amount],
    [t.amounts.overtime_amount, a.overtime_amount],
    [t.inputs.bonuses, slip.inputs.bonuses],
    [t.amounts.absence_amount, -a.absence_amount],
  ];
  const deductions: [string, number][] = [
    [t.amounts.cnss_employee, a.cnss_employee],
    [t.amounts.amo_employee, a.amo_employee],
    [t.amounts.ir, a.ir],
  ];
  const employer: [string, number][] = [
    [t.amounts.employer_cnss, a.employer_cnss],
    [t.amounts.employer_amo, a.employer_amo],
    [t.amounts.employer_family, a.employer_family],
    [t.amounts.employer_tfp, a.employer_tfp],
  ];
  const line = ([label, value]: [string, number], strong = false) => (
    <div key={label} className={`flex justify-between gap-4 py-1.5 ${strong ? "border-t border-sand-200 pt-2.5 font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-ink-500"}>{label}</dt>
      <dd className="tabular-nums">{money(value)}</dd>
    </div>
  );

  return (
    <>
      <Link href={`/${locale}/payroll?period=${period}`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">
        {t.backTo.replace("{month}", monthLabel({ year, month }, locale))}
      </Link>
      <Suspense><DoneBanner t={t} /></Suspense>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card>
            <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold"><bdi>{slip.employee}</bdi></h1>
                <p className="mt-2 flex gap-2">
                  <Badge tone={slip.state === "done" ? "success" : "neutral"}>{t.states[slip.state]}</Badge>
                  {slip.booked && <Badge tone="brand">{t.bookedIn.replace("{name}", slip.booked)}</Badge>}
                  {slip.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
                </p>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                {slip.source === "odoo" && (
                  <a href={`/${locale}/payroll/${slip.id}/pdf`}
                    className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.downloadPdf}</a>
                )}
                {slip.state === "draft" && <ActionButton t={t} locale={locale} kind="validateSlip" id={slip.id} label={t.validate} />}
                {slip.state === "done" && !slip.booked && (
                  <ActionButton t={t} locale={locale} kind="resetSlip" id={slip.id} label={t.reset} variant="secondary" />
                )}
              </div>
            </div>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label}><dt className="text-xs text-ink-500">{label}</dt><dd className="mt-0.5 font-medium">{value}</dd></div>
              ))}
            </dl>
          </Card>
          {slip.state === "draft" ? (
            <Card>
              <h2 className="mb-4 text-lg font-semibold">{t.elements}</h2>
              <SlipForm t={t} locale={locale} id={slip.id} inputs={slip.inputs} />
            </Card>
          ) : (
            <Card><p className="text-sm text-ink-500">{slip.booked ? t.lockedBooked : t.locked}</p></Card>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-3 text-lg font-semibold">{t.breakdown}</h2>
            <dl className="text-sm">
              {earnings.filter(([, v], i) => i === 0 || v !== 0).map((l) => line(l))}
              {line([t.amounts.gross, a.gross], true)}
              {deductions.map((l) => line(l))}
              {slip.inputs.allowances_exempt !== 0 && line([t.inputs.allowances_exempt, slip.inputs.allowances_exempt])}
              {line([t.amounts.net_paid, a.net_paid], true)}
            </dl>
            <p className="mt-3 text-xs text-ink-500">
              {t.taxableNote.replace("{taxable}", formatMAD(a.net_taxable, locale)).replace("{frais}", formatMAD(a.frais_pro, locale))}
            </p>
          </Card>
          <Card>
            <h2 className="mb-3 text-lg font-semibold">{t.employerTitle}</h2>
            <dl className="text-sm">
              {employer.map((l) => line(l))}
              {line([t.amounts.employer_total, a.employer_total], true)}
              {line([t.amounts.total_cost, a.total_cost], true)}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
