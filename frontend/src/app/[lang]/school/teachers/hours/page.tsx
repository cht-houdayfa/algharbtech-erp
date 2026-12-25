import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { formatHours } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { getHoursMonth } from "@/lib/teacher-pay";
import { MonthNav } from "../../absences/common";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { WithholdingForm } from "../pay-forms";

export default async function HoursPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.teacherPay;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/teachers/hours">
      <SchoolTabs dict={dict} locale={locale} active="teachers" />
      <Link href={`/${locale}/school/teachers`} className="text-sm text-brand-700 hover:underline">{dict.school.teachers.back}</Link>
      <h1 className="mt-2 text-2xl font-bold">{k.title}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.teacherPay;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const asked = /^\d{4}-\d{2}$/.test(str(sp.month)) ? str(sp.month) : "";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getHoursMonth(locale, key, asked));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/teachers/hours`;
  const money = (n: number) => <bdi>{formatMoney(n, d.rows[0]?.currency, locale)}</bdi>;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <MonthNav locale={locale} month={d.month} href={(m) => `${base}?month=${m}`} />
      <Card>
        {d.rows.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{t.teachers.name}</th>
                  <th className="py-2 text-end font-medium">{k.hours}</th>
                  <th className="py-2 text-end font-medium">{k.rate}</th>
                  <th className="py-2 text-end font-medium">{k.amount}</th>
                  <th className="py-2 text-end font-medium">{k.net}</th>
                  <th className="py-2 text-end font-medium">{k.state}</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.id} className="border-b border-sand-100 last:border-0">
                    <td className="py-2.5">
                      <Link href={`${base}/${r.teacher_id}?month=${d.month}`} className="font-medium text-brand-700 hover:underline">{r.name}</Link>
                      <p className="text-xs text-ink-500">{k.modes[r.mode]}</p>
                    </td>
                    <td className="py-2.5 text-end tabular-nums">{formatHours(r.hours)}</td>
                    <td className="py-2.5 text-end tabular-nums">{money(r.rate)}</td>
                    <td className="py-2.5 text-end tabular-nums">{money(r.amount)}</td>
                    <td className="py-2.5 text-end tabular-nums">{r.mode === "fees" ? money(r.net) : <span className="text-xs text-ink-500">{k.onPayslip}</span>}</td>
                    <td className="py-2.5 text-end"><Badge tone={r.state === "approved" ? "success" : "warning"}>{k.states[r.state]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {d.rows.some((r) => r.mode === "fees") && <Card><WithholdingForm t={t} locale={locale} month={d.month} rate={d.ir_rate} /></Card>}
    </div>
  );
}
