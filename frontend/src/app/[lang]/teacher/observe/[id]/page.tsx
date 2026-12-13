import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TeacherShell } from "@/components/teacher-shell";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getObsSheet, getTeacherHome } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../../../school/common";
import { ObserveSheet } from "./sheet";

type Params = Promise<{ id: string }>;

export default async function ObservePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="class" path="">
      <Link href={`/${locale}/teacher`} className="text-sm text-brand-700 hover:underline">{dict.teacher.back}</Link>
      <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const raw = (await params).id;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const classId = Number(raw);
  const t = dict.teacher;
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const sp = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : undefined;
  const { key } = await requireSession(locale);
  const homeRes = await guarded(locale, t.notYours, () => getTeacherHome(locale, key), "teacher");
  if ("denied" in homeRes) return <div className="mt-4">{homeRes.denied}</div>;
  if (homeRes.data.features?.observations === false) return <p className="mt-4 rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink-700">{t.featureOff}</p>;
  const subjects = homeRes.data.classes.find((c) => c.id === classId)?.subjects ?? [];
  const subjectId = subjects.find((s) => String(s.id) === str(sp.subject))?.id ?? subjects[0]?.id ?? null;
  if (!subjectId) return <p className="mt-4 text-sm text-ink-500">{t.noSubject}</p>;
  const res = await guarded(locale, t.notYours, () => getObsSheet(locale, key, classId, subjectId, date), "teacher");
  if ("denied" in res) return <div className="mt-4">{res.denied}</div>;
  const s = res.data;
  return (
    <div className="mt-3 flex flex-col gap-3">
      <div>
        <h1 className="text-2xl font-bold">{t.observe.title} · <bdi>{s.class.name}</bdi></h1>
        <p className="mt-1 text-sm text-ink-500">{s.subject?.name} · <bdi>{formatDate(s.date, locale)}</bdi></p>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-brand-700">{t.observe.other}</summary>
        <form action={`/${locale}/teacher/observe/${classId}`} className="mt-2 flex flex-wrap items-end gap-3">
          <label>
            <span className="mb-1 block text-ink-500">{dict.school.timetable.subject}</span>
            <select name="subject" defaultValue={subjectId} className={`${inputClass} w-48`}>
              {subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-ink-500">{dict.school.attendance.date}</span>
            <input name="date" type="date" dir="ltr" max={s.today} defaultValue={s.date} className={`${inputClass} w-44`} />
          </label>
          <button className="rounded-xl bg-white px-4 py-2.5 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.school.attendance.open}</button>
        </form>
      </details>
      <p className="text-xs text-ink-500">{t.observe.privacy}</p>
      <ObserveSheet key={`${classId}-${subjectId}-${s.date}`} t={t.observe} locale={locale} classId={classId} className={s.class.name}
        subjectId={subjectId} date={s.date} today={s.today} categories={s.categories} pupils={s.pupils} saved={s.observations} />
    </div>
  );
}
