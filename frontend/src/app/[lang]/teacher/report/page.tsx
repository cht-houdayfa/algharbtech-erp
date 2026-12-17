import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getTeacherIncidents } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../school/common";
import { IncidentForm } from "../../school/life/forms";
import { IncidentLine } from "../../school/life/lists";

export default async function TeacherReportPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="report" path="/report">
      <h1 className="text-2xl font-bold">{dict.school.life.formTitles.discipline}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.teacher.reportIntro}</p>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, dict.teacher.noAccess, () => getTeacherIncidents(locale, key), "teacher");
  if ("denied" in res) return res.denied;
  const d = res.data;
  const k = dict.school.life;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={dict.school} done={sp.done} />
      <Card>
        {d.pupils.length === 0 ? <p className="text-sm text-ink-500">{dict.teacher.noClasses}</p> : (
          <IncidentForm t={dict.school} locale={locale} back={`/${locale}/teacher/report`} pupils={d.pupils} kinds={d.kinds} today={d.today} />
        )}
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">{dict.teacher.myReports}</h2>
        {d.reports.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
          <ul className="flex flex-col divide-y divide-sand-100 [&>li]:py-3">
            {d.reports.map((i) => (
              <li key={i.id}>
                <IncidentLine dict={dict} locale={locale} i={i} />
                <p className="mt-1 text-xs text-ink-500">{k.states[i.state]}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
