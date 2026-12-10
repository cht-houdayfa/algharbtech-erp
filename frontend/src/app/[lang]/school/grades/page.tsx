import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getGradebook, getResults, getSetup, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { MarksForm, PublishForm, RemarksForm, SubjectForm } from "./forms";

const MENTION_TONE = { excellent: "success", very_good: "success", good: "brand", fair: "neutral", insufficient: "danger" } as const;

export default async function GradesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/grades">
      <SchoolTabs dict={dict} locale={locale} active="grades" />
      <h1 className="text-2xl font-bold">{t.grades.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.grades.intro}</p>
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
  const view = str(sp.view) === "results" ? "results" : "marks";
  const { key } = await requireSession(locale);
  const setupRes = await guarded(locale, t.noAccess, () => getSetup(locale, key));
  if ("denied" in setupRes) return setupRes.denied;
  const { classes, manager } = setupRes.data;
  if (classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  const cls = classes.find((c) => String(c.id) === str(sp.class)) ?? classes[0];
  const subjectParam = /^\d+$/.test(str(sp.subject)) ? Number(sp.subject) : null;
  const res = await guarded(locale, t.noAccess, () => Promise.all([getGradebook(locale, key, cls.id, term, subjectParam), view === "results" ? getResults(locale, key, cls.id, term) : null]));
  if ("denied" in res) return res.denied;
  const [book, results] = res.data;
  const base = `/${locale}/school/grades`;
  const q = (over: Record<string, string>) => `${base}?${new URLSearchParams({ class: String(cls.id), term, ...(view === "results" ? { view } : {}), ...(book.subject_id ? { subject: String(book.subject_id) } : {}), ...over })}`;
  const back = `?class=${cls.id}&term=${term}`;
  const pill = (active: boolean) => `rounded-lg px-3 py-1.5 ${active ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`;
  const subject = book.subjects.find((s) => s.id === book.subject_id);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <div className="flex flex-wrap items-end gap-3">
        <form action={base} className="flex items-end gap-2">
          <input type="hidden" name="term" value={term} />
          {view === "results" && <input type="hidden" name="view" value="results" />}
          <label className="text-sm"><span className="mb-1 block text-ink-500">{t.students.class}</span>
            <select name="class" defaultValue={cls.id} className={`${inputClass} w-48`}>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.level_name}</option>)}
            </select>
          </label>
          <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
        </form>
        <nav className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {(["1", "2"] as const).map((tm) => <Link key={tm} href={q({ term: tm })} aria-current={tm === term ? "page" : undefined} className={pill(tm === term)}>{t.grades.terms[tm]}</Link>)}
        </nav>
        <nav className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          <Link href={`${base}?class=${cls.id}&term=${term}${book.subject_id ? `&subject=${book.subject_id}` : ""}`} aria-current={view === "marks" ? "page" : undefined} className={pill(view === "marks")}>{t.grades.marks}</Link>
          <Link href={`${base}?class=${cls.id}&term=${term}&view=results`} aria-current={view === "results" ? "page" : undefined} className={pill(view === "results")}>{t.grades.results}</Link>
        </nav>
      </div>

      {view === "marks" ? (
        <Card>
          {book.subjects.length === 0 ? <p className="text-sm text-ink-500">{t.grades.noSubjects}</p> : (
            <>
              <nav className="mb-4 flex flex-wrap gap-1 text-sm">
                {book.subjects.map((s) => (
                  <Link key={s.id} href={q({ subject: String(s.id) })} aria-current={s.id === book.subject_id ? "page" : undefined}
                    className={`rounded-lg px-3 py-1.5 ring-1 ${s.id === book.subject_id ? "bg-brand-600 font-semibold text-white ring-brand-600" : "ring-sand-200 hover:bg-sand-100"}`}>
                    {s.name} <span className="text-xs opacity-75">×{s.coefficient}</span>
                  </Link>
                ))}
              </nav>
              {subject && (book.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
                <MarksForm key={`${cls.id}-${term}-${subject.id}`} t={t} locale={locale} classId={cls.id} term={term} subjectId={subject.id} tests={book.tests} pupils={book.pupils} />
              ))}
            </>
          )}
        </Card>
      ) : results && (
        <Card>
          {results.published !== undefined && (
            <div className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm ${results.published ? "bg-success-100 text-success-700" : "bg-sand-100 text-ink-700"}`}>
              <p>{results.published ? t.grades.publishedNote : t.grades.unpublishedNote}</p>
              {results.can_publish && <PublishForm t={t} locale={locale} classId={cls.id} term={term} published={results.published} />}
            </div>
          )}
          {results.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
            <RemarksForm key={`${cls.id}-${term}`} t={t} locale={locale} classId={cls.id} term={term} pupils={results.pupils}>
              {results.stats.class_average != null && (
                <p className="text-sm text-ink-500">{t.grades.classAverage} <span className="font-semibold text-ink-900 tabular-nums">{results.stats.class_average.toFixed(2)}</span>
                  {results.stats.best != null && <> · {t.grades.best} <span className="tabular-nums">{results.stats.best.toFixed(2)}</span></>}</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-ink-500">
                    <tr className="border-b border-sand-200">
                      <th className="py-2 text-start font-medium">{t.grades.rank}</th>
                      <th className="py-2 text-start font-medium">{t.students.name}</th>
                      {results.subjects.map((s) => <th key={s.id} className="px-2 py-2 text-center font-medium">{s.name}<span className="block opacity-75">×{s.coefficient}</span></th>)}
                      <th className="py-2 text-end font-medium">{t.grades.general}</th>
                      <th className="px-2 py-2 text-start font-medium">{t.grades.mention}</th>
                      <th className="py-2 text-start font-medium">{t.grades.remark}</th>
                      <th className="py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {[...results.pupils].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((p) => (
                      <tr key={p.id} className="border-b border-sand-100 align-middle last:border-0">
                        <td className="py-2 font-semibold tabular-nums">{p.rank ?? "—"}</td>
                        <td className="py-2"><Link href={`/${locale}/school/students/${p.id}`} className="font-medium hover:underline">{p.name}</Link></td>
                        {results.subjects.map((s) => <td key={s.id} className="px-2 py-2 text-center tabular-nums">{p.subjects[String(s.id)]?.toFixed(2) ?? "—"}</td>)}
                        <td className="py-2 text-end font-bold tabular-nums">{p.average?.toFixed(2) ?? "—"}</td>
                        <td className="px-2 py-2">{p.mention && <Badge tone={MENTION_TONE[p.mention]}>{t.grades.mentions[p.mention]}</Badge>}</td>
                        <td className="py-2"><input name={`remark_${p.id}`} defaultValue={p.remark} maxLength={500} aria-label={`${t.grades.remark} ${p.name}`} className={`${inputClass} min-w-56 py-1.5 text-xs`} /></td>
                        <td className="whitespace-nowrap py-2 ps-3 text-end"><a href={`/${locale}/school/report-card/${p.id}/${term}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.grades.reportCard}</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </RemarksForm>
          )}
        </Card>
      )}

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
