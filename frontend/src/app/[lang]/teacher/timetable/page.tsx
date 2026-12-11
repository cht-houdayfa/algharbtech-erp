import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import { Card } from "@/components/ui";
import { WeekGrid } from "@/components/week-grid";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getTeacherHome } from "@/lib/school";
import { formatHours } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "../../school/common";

export default async function TeacherTimetablePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="timetable" path="/timetable">
      <h1 className="mb-4 text-2xl font-bold">{dict.teacher.timetable}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Week dict={dict} locale={locale} />
      </Suspense>
    </TeacherShell>
  );
}

async function Week({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.teacher;
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTeacherHome(locale, key), "teacher");
  if ("denied" in res) return res.denied;
  const h = res.data;
  return (
    <Card>
      <p className="mb-3 text-sm text-ink-500">{h.year && <><bdi>{h.year.name}</bdi> · </>}{t.weekHours.replace("{h}", formatHours(h.hours))}</p>
      <WeekGrid locale={locale} lessons={h.lessons} show={["class", "room"]} empty={dict.school.timetable.free} today={h.weekday} />
    </Card>
  );
}
