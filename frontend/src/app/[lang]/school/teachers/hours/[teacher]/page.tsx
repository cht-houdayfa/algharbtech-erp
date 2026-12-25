import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { formatHours } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { getHoursStatement } from "@/lib/teacher-pay";
import { MonthNav } from "../../../absences/common";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../../common";
import { DeleteExtra, ExtraForm, LineToggle, StateButton } from "../../pay-forms";

type Params = Promise<{ teacher: string }>;

export default async function TeacherHoursPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/teachers/hours">
      <SchoolTabs dict={dict} locale={locale} active="teachers" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const raw = (await params).teacher;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const t = dict.school;
  const k = t.teacherPay;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const asked = /^\d{4}-\d{2}$/.test(str(sp.month)) ? str(sp.month) : "";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getHoursStatement(locale, key, Number(raw), asked));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const approved = d.state === "approved";
  const s = { statement: d.id, teacher: d.teacher_id, month: d.month };
  const money = (n: number) => <bdi>{formatMoney(n, d.currency, locale)}</bdi>;
  const day = (date: string) => <bdi>{formatDate(date, locale)}</bdi>;
  const last = new Date(Date.UTC(Number(d.month.slice(0, 4)), Number(d.month.slice(5)), 0)).toISOString().slice(0, 10);
  const figures = [[k.hours, formatHours(d.hours)], [k.rate, money(d.rate)], [k.amount, money(d.amount)],
    ...(d.mode === "fees" ? [[`${k.withheld}${d.ir_rate === null ? "" : ` ${d.ir_rate}%`}`, money(d.ir_amount)], [k.net, money(d.net)]] as const : [])] as const;
  return (
    <div className="flex flex-col gap-5">
      <Link href={`/${locale}/school/teachers/hours?month=${d.month}`} className="text-sm text-brand-700 hover:underline">{k.back}</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{d.name} <Badge tone={approved ? "success" : "warning"}>{k.states[d.state]}</Badge></h1>
        <MonthNav locale={locale} month={d.month} href={(m) => `/${locale}/school/teachers/hours/${d.teacher_id}?month=${m}`} />
      </div>
      <p className="text-sm text-ink-500">{k.modes[d.mode]}{d.until && <> · {k.until} {day(d.until)}</>}</p>
      <DoneNote t={t} done={sp.done} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {figures.map(([label, value]) => (
          <div key={label} className="rounded-card bg-white p-4 shadow-sm ring-1 ring-sand-200">
            <p className="text-xs text-ink-500">{label}</p>
            <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <StateButton t={t} locale={locale} s={s} approved={approved} />
        {approved && d.mode === "fees" && (
          <a href={`/${locale}/school/hours/${d.id}/pdf?doc=${locale}`} className="text-sm font-semibold text-brand-700 hover:underline">{k.print}</a>
        )}
        {d.mode === "fees" && d.ir_rate === null && (
          <Link href={`/${locale}/school/teachers/hours?month=${d.month}`} className="text-sm text-warning-700 underline">{k.noRate}</Link>
        )}
        {d.payslip_id && <Link href={`/${locale}/payroll/${d.payslip_id}`} className="text-sm font-semibold text-brand-700 hover:underline">{k.openPayslip}</Link>}
      </div>
      <Card>
        <h2 className="mb-2 font-semibold">{k.lessons}</h2>
        {d.lines.length === 0 ? <p className="text-sm text-ink-500">{k.noLesson}</p> : (
          <ul className="divide-y divide-sand-100">
            {d.lines.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
                <span className={`min-w-0 ${l.counted ? "" : "text-ink-500 line-through"}`}>
                  <span className="font-medium">{day(l.date)}</span>
                  {l.start && <> · <bdi dir="ltr">{l.start} – {l.end}</bdi></>}
                  <span className="block text-xs text-ink-500">
                    {[k.kinds[l.kind], l.class_name, l.subject_name, l.note].filter(Boolean).map((part, i) => <span key={i}>{i > 0 && " · "}<bdi>{part}</bdi></span>)}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className={`font-semibold tabular-nums ${l.counted ? "" : "text-ink-500 line-through"}`}>{formatHours(l.hours)}</span>
                  {!approved && (l.kind === "extra" ? <DeleteExtra t={t} locale={locale} s={s} line={l.id} /> : <LineToggle t={t} locale={locale} s={s} line={l.id} counted={l.counted} />)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {!approved && (
        <Card>
          <h2 className="mb-3 font-semibold">{k.extra}</h2>
          <ExtraForm t={t} locale={locale} s={s} min={`${d.month}-01`} max={d.until && d.until < last ? d.until : last} />
        </Card>
      )}
    </div>
  );
}
