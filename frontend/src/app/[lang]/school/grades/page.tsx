import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getGradebook, getSetup, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { MarkbookBar, MarkLog, MarksForm, SubjectForm } from "./forms";
import { ClassTermPicker, GradesNav } from "./nav";

export default async function GradesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/grades">
      <SchoolTabs dict={dict} locale={locale} active="grades" />
      <h1 className="text-2xl font-bold">{t.grades.title}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{t.grades.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const term: Term = str(sp.term) === "2" ? "2" : "1";
  const { key } = await requireSession(locale);
  const setupRes = await guarded(locale, t.noAccess, () => getSetup(locale, key));
  if ("denied" in setupRes) return setupRes.denied;
  const { classes, manager } = setupRes.data;
  if (classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  const cls = classes.find((c) => String(c.id) === str(sp.class)) ?? classes[0];
  const subjectParam = /^\d+$/.test(str(sp.subject)) ? Number(sp.subject) : null;
  const res = await guarded(locale, t.noAccess, () => getGradebook(locale, key, cls.id, term, subjectParam));
  if ("denied" in res) return res.denied;
  const book = res.data;
  const base = `/${locale}/school/grades`;
  const q = (over: Record<string, string>) => `${base}?${new URLSearchParams({ class: String(cls.id), term, ...(book.subject_id ? { subject: String(book.subject_id) } : {}), ...over })}`;
  const back = `?class=${cls.id}&term=${term}`;
  const subject = book.subjects.find((s) => s.id === book.subject_id);
  return (
    <div className="flex flex-col gap-6">
      <GradesNav t={t} locale={locale} active="marks" classId={cls.id} term={term} manager={manager} />
      <DoneNote t={t} done={sp.done} />
      <ClassTermPicker t={t} action={base} classes={classes} classId={cls.id} term={term} />
      <Card>
        {book.subjects.length === 0 ? <p className="text-sm text-ink-500">{t.grades.noSubjects}</p> : (
          <div className="flex flex-col gap-4">
            <nav className="flex flex-wrap gap-1 text-sm">
              {book.subjects.map((s) => (
                <Link key={s.id} href={q({ subject: String(s.id) })} aria-current={s.id === book.subject_id ? "page" : undefined}
                  className={`rounded-lg px-3 py-1.5 ring-1 ${s.id === book.subject_id ? "bg-brand-600 font-semibold text-white ring-brand-600" : "ring-sand-200 hover:bg-sand-100"}`}>
                  {s.name} <span className="text-xs opacity-75">×{s.coefficient}</span>
                </Link>
              ))}
            </nav>
            {subject && (book.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
              <>
                <MarkbookBar t={t} locale={locale} book={book} />
                <MarksForm key={`${cls.id}-${term}-${subject.id}-${book.markbook?.state}`} t={t} locale={locale} book={book} />
                <MarkLog t={t} locale={locale} book={book} />
              </>
            ))}
          </div>
        )}
      </Card>

      {manager && (
        <Card>
          <h2 className="mb-1 font-semibold">{t.grades.subjectsOf.replace("{level}", cls.level_name)}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.grades.subjectsHelp}</p>
          {book.subjects.length > 0 && (
            <ul className="mb-4 divide-y divide-sand-100 text-sm">
              {book.subjects.map((s) => (
                <li key={s.id} className="py-2">
                  <details>
                    <summary className="flex cursor-pointer items-center justify-between"><span>{s.name} <span className="text-ink-500">×{s.coefficient}</span></span><span className="text-xs font-semibold text-brand-700">{t.setup.edit}</span></summary>
                    <div className="mt-3"><SubjectForm t={t} locale={locale} levelId={cls.level_id} back={back} subject={s} /></div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <div className="rounded-xl bg-sand-50 p-4"><SubjectForm t={t} locale={locale} levelId={cls.level_id} back={back} /></div>
        </Card>
      )}
    </div>
  );
}
