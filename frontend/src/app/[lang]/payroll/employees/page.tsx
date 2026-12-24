import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getPayrollEmployees } from "@/lib/payroll";
import { percentValue } from "@/lib/payroll-query";
import { requireSession } from "@/lib/session";
import { getStaff, type StaffName } from "@/lib/school";
import { ExtraDoneBanner } from "../more-forms";
import { guarded } from "../guard";

export default async function PayrollEmployeesPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const x = dict.payrollExtra;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll/employees">
      <PayrollTabs dict={dict} locale={locale} active="employees" />
      <h1 className="text-2xl font-bold">{x.employees.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{x.employees.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <EmployeesView dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function EmployeesView({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const p = dict.payroll, x = dict.payrollExtra;
  const key = odooConfigured() ? (await requireSession(locale)).key : null;
  const res = await guarded(locale, p.noAccess, () => getPayrollEmployees(locale, key));
  if ("denied" in res) {
    // The school's secretary has no payroll rights: names, jobs and phones only.
    const staff = key ? await getStaff(locale, key) : null;
    return staff ? <Directory dict={dict} staff={staff} /> : res.denied;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  return (
    <>
    <Suspense><ExtraDoneBanner x={x} /></Suspense>
    {key && (
      <Link href={`/${locale}/payroll/employees/new`} className="mb-4 inline-block rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">
        {x.file.add}
      </Link>
    )}
    <Card>
      {res.data.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">{p.empty}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-500">
              <tr>
                <th className="py-2 text-start font-medium">{p.employee}</th>
                <th className="py-2 text-end font-medium">{p.inputs.base_salary}</th>
                <th className="py-2 text-end font-medium">{x.employees.cimr}</th>
                <th className="py-2 text-end font-medium">{x.employees.recurring}</th>
                <th className="py-2 text-end font-medium">{x.employees.advances}</th>
              </tr>
            </thead>
            <tbody>
              {res.data.map((e) => (
                <tr key={e.id} className="border-t border-sand-200">
                  <td className="py-2.5">
                    <Link href={`/${locale}/payroll/employees/${e.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{e.name}</bdi></Link>
                    {(e.job || e.phone) && <p className="text-xs text-ink-500">{e.job}{e.job && e.phone && " · "}{e.phone && <bdi dir="ltr">{e.phone}</bdi>}</p>}
                    {(e.license_state === "soon" || e.license_state === "expired") && <Badge tone={e.license_state === "soon" ? "warning" : "danger"}>{x.file.license[e.license_state]}</Badge>}
                  </td>
                  <td className="py-2.5 text-end tabular-nums">{money(e.wage)}</td>
                  <td className="py-2.5 text-end tabular-nums">{e.cimr_rate ? <bdi dir="ltr">{percentValue(e.cimr_rate)} %</bdi> : "—"}</td>
                  <td className="py-2.5 text-end tabular-nums">{e.recurring ? money(e.recurring) : "—"}</td>
                  <td className="py-2.5 text-end tabular-nums">{e.advances ? money(e.advances) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
    </>
  );
}

function Directory({ dict, staff }: { dict: Dictionary; staff: StaffName[] }) {
  const x = dict.payrollExtra;
  return (
    <Card>
      <p className="mb-3 text-sm text-ink-500">{x.file.directory}</p>
      <ul className="flex flex-col">
        {staff.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-sand-200 py-2.5 text-sm first:border-0">
            <span><span className="font-medium"><bdi>{e.name}</bdi></span>{e.job && <span className="ms-2 text-ink-500">{e.job}</span>}</span>
            {e.phone && <a href={`tel:${e.phone}`} dir="ltr" className="text-brand-700">{e.phone}</a>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
