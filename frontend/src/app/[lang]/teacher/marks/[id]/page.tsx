import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TeacherShell } from "@/components/teacher-shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getCompEvidence, getGradebook, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../../school/common";
import { EvidenceCard } from "../../../school/grades/evidence";
import { MarkbookBar, MarkLog, MarksForm } from "../../../school/grades/forms";

type Params = Promise<{ id: string }>;

export default async function TeacherMarksPage({ params, searchParams }: { params: Params; searchParams: Search }) {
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
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const term: Term = str(sp.term) === "2" ? "2" : "1";
  const subject = Number(str(sp.subject)) || null;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, dict.teacher.notYours, () => getGradebook(locale, key, classId, term, subject), "teacher");
  if ("denied" in res) return <div className="mt-4">{res.denied}</div>;
  const g = res.data;
  const current = g.subjects.find((s) => s.id === g.subject_id);
  const evidence = current ? await getCompEvidence(locale, key, classId, current.id, term).catch(() => null) : null;
  return (
    <div className="mt-3 flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{dict.teacher.marksTitle} · <bdi>{g.class.name}</bdi></h1>
      <DoneNote t={t} done={sp.done} />
      <Card>
        <form action={`/${locale}/teacher/marks/${classId}`} className="mb-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-ink-500">{t.timetable.subject}</span>
            <select name="subject" defaultValue={g.subject_id ?? undefined} className={`${inputClass} w-48`}>
              {g.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-ink-500">{dict.teacher.term}</span>
            <select name="term" defaultValue={term} className={`${inputClass} w-40`}>
              <option value="1">{t.grades.terms["1"]}</option>
              <option value="2">{t.grades.terms["2"]}</option>
            </select>
          </label>
          <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
        </form>
        {!current ? <p className="text-sm text-ink-500">{dict.teacher.noSubject}</p> : g.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
          <>
            <h2 className="mb-2 font-semibold">{current.name} · {t.grades.terms[term]}</h2>
            <div className="flex flex-col gap-4">
              <MarkbookBar t={t} locale={locale} book={g} area="teacher" />
              <MarksForm key={`${classId}-${term}-${current.id}-${g.markbook?.state}`} t={t} locale={locale} book={g} area="teacher" />
              <MarkLog t={t} locale={locale} book={g} />
            </div>
            {evidence && <EvidenceCard t={dict.teacher.evidence} evidence={evidence} pupils={g.pupils} />}
          </>
        )}
      </Card>
    </div>
  );
}
