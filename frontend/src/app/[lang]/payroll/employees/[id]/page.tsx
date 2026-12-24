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
import { getContractTypes, getEmployeeFile, getEmployeeProfile } from "@/lib/payroll";
import { getEmployeeLinks } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { CrewRow } from "../../../school/transport/live/crew-panel";
import { EmployeeForm } from "../../employee-form";
import { guarded } from "../../guard";
import { ExtraDoneBanner, ProfileForm, RecurringForm, SmallAction } from "../../more-forms";

type Params = Promise<{ id: string }>;

export default async function EmployeePayrollPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll/employees">
      <PayrollTabs dict={dict} locale={locale} active="employees" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <ProfileView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function ProfileView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const p = dict.payroll, x = dict.payrollExtra;
  const id = Number((await params).id);
  const key = odooConfigured() ? (await requireSession(locale)).key : null;
  const res = await guarded(locale, p.noAccess, () => (Number.isInteger(id) && id > 0 ? getEmployeeProfile(locale, key, id) : Promise.resolve(null)));
  if ("denied" in res) return res.denied;
  const e = res.data;
  const back = <Link href={`/${locale}/payroll/employees`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{x.employees.back}</Link>;
  if (!e) return <>{back}<Card><p className="py-6 text-center text-sm text-ink-500">{x.employees.notFound}</p></Card></>;
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const [file, contracts, links] = key
    ? await Promise.all([getEmployeeFile(locale, key, e.id), getContractTypes(locale, key), getEmployeeLinks(locale, key, e.id)])
    : [null, [], null];
  return (
    <>
      {back}
      <Suspense><ExtraDoneBanner x={x} /></Suspense>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card>
            <h1 className="text-2xl font-bold"><bdi>{e.name}</bdi></h1>
            <p className="mt-1 text-sm text-ink-500">
              {[e.job, `${p.inputs.base_salary} : ${formatMAD(e.wage, locale)}`,
                e.seniority_date ? x.employees.since.replace("{date}", formatDate(e.seniority_date, locale)) : ""].filter(Boolean).join(" · ")}
            </p>
            {file && (file.license_state === "soon" || file.license_state === "expired") && (
              <p className="mt-2"><Badge tone={file.license_state === "soon" ? "warning" : "danger"}>{x.file.license[file.license_state]}</Badge></p>
            )}
            {e.source === "demo" && <p className="mt-2"><Badge tone="warning">{dict.dashboard.demoData}</Badge></p>}
          </Card>
          {file && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold">{x.file.title}</h2>
              <EmployeeForm key={JSON.stringify(file)} p={p} f={x.file} locale={locale} contracts={contracts} employee={file} />
            </Card>
          )}
          {links && (links.buses.length > 0 || links.crew || links.teacher_id) && (
            <Card>
              <h2 className="mb-2 text-lg font-semibold">{x.file.school}</h2>
              {links.buses.map((b) => (
                <p key={b.id} className="text-sm">{dict.bus.roles[b.role]} · <bdi>{b.name}</bdi></p>
              ))}
              {links.teacher_id && (
                <Link href={`/${locale}/school/teachers/${links.teacher_id}`} className="text-sm text-brand-700 hover:underline">{x.file.teacher}</Link>
              )}
              {links.crew && (
                <ul className="flex flex-col">
                  <CrewRow m={links.crew} t={dict.school} b={dict.bus} s={dict.share} locale={locale}
                    buses={[{ id: links.crew.bus_id, name: links.crew.bus_name }]} />
                </ul>
              )}
            </Card>
          )}
          <Card>
            <h2 className="mb-1 text-lg font-semibold">{x.profile.recurringTitle}</h2>
            <p className="mb-4 text-sm text-ink-500">{x.profile.recurringHelp}</p>
            {e.recurring.length === 0 ? <p className="text-sm text-ink-500">{x.profile.noRecurring}</p> : (
              <ul className="flex flex-col">
                {e.recurring.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-sand-200 py-2.5 text-sm first:border-0">
                    <span>
                      <span className="font-medium">{r.element}</span>
                      <span className="ms-2"><Badge tone={r.kind === "exempt" ? "success" : "neutral"}>{x.kinds[r.kind]}</Badge></span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{money(r.amount)}</span>
                      <SmallAction p={p} locale={locale} kind="removeRecurring" hidden={{ employee: e.id, recurring: r.id }} label={x.lines.remove} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <RecurringForm p={p} x={x} locale={locale} employee={e.id} elements={e.elements} />
          </Card>
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">{x.advances.title}</h2>
              <Link href={`/${locale}/payroll/advances?employee=${e.id}`} className="rounded-xl bg-white px-3 py-1.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">
                {x.advanceForm.title}
              </Link>
            </div>
            {e.advances.length === 0 ? <p className="text-sm text-ink-500">{x.advances.empty}</p> : (
              <ul className="flex flex-col">
                {e.advances.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-sand-200 py-2.5 text-sm first:border-0">
                    <Link href={`/${locale}/payroll/advances/${a.id}`} className="text-brand-700 hover:underline">
                      {x.advanceKinds[a.kind]} · {formatDate(a.date, locale)}
                    </Link>
                    <span className="flex items-center gap-3">
                      <span className="tabular-nums">{x.repayments.left.replace("{amount}", formatMAD(a.remaining, locale))}</span>
                      <Badge tone={a.state === "done" ? "success" : "brand"}>{x.advances.statuses[a.state]}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">{x.profile.title}</h2>
          <ProfileForm p={p} x={x} locale={locale} employee={e.id} values={e} />
        </Card>
      </div>
    </>
  );
}
