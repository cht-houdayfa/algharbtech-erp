import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getContractTypes } from "@/lib/payroll";
import { requireSession } from "@/lib/session";
import { EmployeeForm } from "../../employee-form";
import { guarded } from "../../guard";

export default async function NewEmployeePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const x = dict.payrollExtra;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll/employees">
      <PayrollTabs dict={dict} locale={locale} active="employees" />
      <Link href={`/${locale}/payroll/employees`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{x.employees.back}</Link>
      <h1 className="mb-4 text-2xl font-bold">{x.file.add}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const p = dict.payroll, x = dict.payrollExtra;
  if (!odooConfigured()) return <Card><p className="py-6 text-center text-sm text-ink-500">{p.errors.demo}</p></Card>;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, p.noAccess, () => getContractTypes(locale, key));
  if ("denied" in res) return res.denied;
  return <Card><EmployeeForm p={p} f={x.file} locale={locale} contracts={res.data} /></Card>;
}
