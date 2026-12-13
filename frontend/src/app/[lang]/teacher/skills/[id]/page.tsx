import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TeacherShell } from "@/components/teacher-shell";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getCompSheet, getTeacherHome, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../../../school/common";
import { SkillsSheet } from "./sheet";

type Params = Promise<{ id: string }>;

export default async function SkillsPage({ params, searchParams }: { params: Params; searchParams: Search }) {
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

/** The term in progress: the first until the end of January. */
const currentTerm = (): Term => (new Date().getMonth() <= 0 || new Date().getMonth() >= 8 ? "1" : "2");

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const raw = (await params).id;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const classId = Number(raw);
  const t = dict.teacher;
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const sp = await searchParams;
  const term: Term = str(sp.term) === "1" || str(sp.term) === "2" ? (str(sp.term) as Term) : currentTerm();
  const { key } = await requireSession(locale);
  const homeRes = await guarded(locale, t.notYours, () => getTeacherHome(locale, key), "teacher");
  if ("denied" in homeRes) return <div className="mt-4">{homeRes.denied}</div>;
  if (homeRes.data.features?.competencies === false) return <p className="mt-4 rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink-700">{t.featureOff}</p>;
  const subjects = homeRes.data.classes.find((c) => c.id === classId)?.subjects ?? [];
  const subjectId = subjects.find((s) => String(s.id) === str(sp.subject))?.id ?? subjects[0]?.id ?? null;
  if (!subjectId) return <p className="mt-4 text-sm text-ink-500">{t.noSubject}</p>;
  const res = await guarded(locale, t.notYours, () => getCompSheet(locale, key, classId, subjectId, term), "teacher");
  if ("denied" in res) return <div className="mt-4">{res.denied}</div>;
  const s = res.data;
  const k = t.skills;
  return (
    <div className="mt-3 flex flex-col gap-3">
      <div>
        <h1 className="text-2xl font-bold">{k.title} · <bdi>{s.class.name}</bdi></h1>
        <p className="mt-1 text-sm text-ink-500">{s.subject.name} · {dict.school.grades.terms[s.term]} · {k.overall.replace("{n}", String(s.rated)).replace("{total}", String(s.expected))}</p>
      </div>
      <form action={`/${locale}/teacher/skills/${classId}`} className="flex flex-wrap items-end gap-2 text-sm">
        <select name="subject" defaultValue={subjectId} aria-label={dict.school.timetable.subject} className={`${inputClass} w-44`}>
          {subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <select name="term" defaultValue={term} aria-label={t.term} className={`${inputClass} w-40`}>
          <option value="1">{dict.school.grades.terms["1"]}</option>
          <option value="2">{dict.school.grades.terms["2"]}</option>
        </select>
        <button className="rounded-xl bg-white px-4 py-2.5 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.school.attendance.open}</button>
      </form>
      {!s.published || s.competencies.length === 0 ? <p className="rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink-500">{k.notPublished}</p>
        : s.closed ? <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{t.closed}</p>
        : s.pupils.length === 0 ? <p className="text-sm text-ink-500">{dict.school.students.none}</p> : (
          <SkillsSheet key={`${classId}-${subjectId}-${term}`} t={k} locale={locale} classId={classId} className={s.class.name}
            subjectId={subjectId} term={s.term} competencies={s.competencies} pupils={s.pupils} saved={s.levels} />
        )}
    </div>
  );
}
