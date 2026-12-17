import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getAbsences } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { AbsenceCounts, AbsenceWhen, MonthNav } from "./common";
import { AbsenceForm } from "./forms";

export default async function AbsencesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.absences;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/absences">
      <SchoolTabs dict={dict} locale={locale} active="absences" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.absences;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const month = /^\d{4}-\d{2}$/.test(str(sp.month)) ? str(sp.month) : "";
  const res = await guarded(locale, t.noAccess, () => getAbsences(locale, key, month));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/absences`;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      {d.to_decide > 0 && (
        <p role="status" className="rounded-xl bg-warning-100 px-4 py-3 text-sm font-semibold text-warning-700">{k.toDecide.replace("{n}", String(d.to_decide))}</p>
      )}
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="flex flex-col gap-3 xl:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <MonthNav locale={locale} month={d.month} href={(m) => `${base}?month=${m}`} />
            <Link href={`${base}/report?month=${d.month}`} className="text-sm font-semibold text-brand-700 hover:underline">{k.reportLink}</Link>
          </div>
          {d.absences.length === 0 ? <Card><p className="text-sm text-ink-500">{k.none}</p></Card> : (
            <ul className="flex flex-col gap-3">
              {d.absences.map((a) => (
                <li key={a.id}>
                  <Link href={`${base}/${a.id}`} className="block rounded-card bg-white p-4 shadow-sm ring-1 ring-sand-200 hover:ring-brand-500">
                    <p className="flex flex-wrap items-baseline justify-between gap-2">
                      <bdi className="font-semibold">{a.teacher_name}</bdi>
                      <span className="text-xs text-ink-500">{k.reasons[a.reason]}{a.justified && ` · ${k.justifiedShort}`}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-ink-500"><AbsenceWhen a={a} locale={locale} /></p>
                    <div className="mt-2"><AbsenceCounts a={a} dict={dict} /></div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Card className="h-fit xl:col-span-2">
          <h2 className="mb-1 font-semibold">{k.addTitle}</h2>
          <p className="mb-4 text-sm text-ink-500">{k.addHelp}</p>
          {d.teachers.length === 0 ? <p className="text-sm text-ink-500">{k.noTeachers}</p> : (
            <AbsenceForm t={t} locale={locale} teachers={d.teachers} reasons={d.reasons}
              draft={{ id: "", teacher: "", date_from: d.today, date_to: "", partial: "", start: "", end: "", reason: "sick", justified: "", note: "" }} />
          )}
        </Card>
      </div>
    </div>
  );
}
