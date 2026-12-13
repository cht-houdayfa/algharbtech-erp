import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getCompGrid, getFeatures, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { publishCompetencies } from "../actions";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { FeatureSwitch } from "../feature-switch";
import { CompetencyForm } from "./forms";

export default async function CompetenciesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/competencies">
      <SchoolTabs dict={dict} locale={locale} active="competencies" />
      <h1 className="text-2xl font-bold">{t.competencies.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.competencies.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.competencies;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const [res, features] = await Promise.all([
    guarded(locale, t.noAccess, () => getCompGrid(locale, key, Number(str(sp.level)) || null)),
    getFeatures(locale, key).catch(() => null),
  ]);
  if ("denied" in res) return res.denied;
  const g = res.data;
  const base = `/${locale}/school/competencies`;
  if (!g.level_id) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      {str(sp.error) && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{str(sp.error)}</p>}
      {features && <FeatureSwitch t={t.features} locale={locale} feature="competencies" on={features.competencies} manager={features.manager} />}
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label={k.level} className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {g.levels.map((lv) => (
            <Link key={lv.id} href={`${base}?level=${lv.id}`} aria-current={lv.id === g.level_id ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${lv.id === g.level_id ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>{lv.name}</Link>
          ))}
        </nav>
        {g.manager && <Link href={`/${locale}/school/import?kind=competencies`} className="ms-auto text-sm font-semibold text-brand-700 hover:underline">{k.importLink}</Link>}
      </div>
      <p className="text-xs text-ink-500">{k.levelsHelp}</p>
      {g.subjects.length === 0 && <Card><p className="text-sm text-ink-500">{k.noSubjects}</p></Card>}
      {g.subjects.map((s) => (
        <Card key={s.id}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{s.name}</h2>
            {s.published ? <Badge tone="success">{k.published}</Badge> : <Badge tone="neutral">{k.draft}</Badge>}
            {g.manager && (
              <form action={publishCompetencies} className="ms-auto">
                <input type="hidden" name="lang" value={locale} />
                <input type="hidden" name="subject_id" value={s.id} />
                <input type="hidden" name="level_id" value={g.level_id ?? ""} />
                <input type="hidden" name="published" value={s.published ? "0" : "1"} />
                <button disabled={!s.published && s.competencies.length === 0}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40 ${s.published ? "bg-white ring-1 ring-sand-200 hover:bg-sand-100" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
                  {s.published ? k.unpublish : k.publish}
                </button>
              </form>
            )}
          </div>
          {(["1", "2"] as Term[]).map((term) => {
            const list = s.competencies.filter((c) => c.term === term);
            const active = list.filter((c) => c.active).length;
            return (
              <div key={term} className="mb-4 last:mb-0">
                <h3 className="mb-2 text-sm font-semibold text-ink-700">{t.grades.terms[term]} · {k.count.replace("{n}", String(active))}</h3>
                {active > g.advised && <p className="mb-2 rounded-lg bg-warning-100 px-3 py-1.5 text-xs text-warning-700">{k.tooMany.replace("{n}", String(g.advised))}</p>}
                {list.length === 0 && <p className="mb-2 text-xs text-ink-500">{k.none}</p>}
                <ul className="flex flex-col gap-2">
                  {list.map((c) => (
                    <li key={c.id} className={c.active ? "" : "opacity-60"}>
                      {g.manager ? <CompetencyForm t={t} locale={locale} levelId={g.level_id!} subjectId={s.id} languages={g.languages} competency={c} />
                        : <p className="text-sm"><bdi className="font-semibold">{c.code}</bdi> · {c.name}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {g.manager && (
            <div className="mt-3 border-t border-sand-100 pt-3">
              <p className="mb-2 text-xs font-semibold text-ink-500">{k.new}</p>
              <CompetencyForm t={t} locale={locale} levelId={g.level_id!} subjectId={s.id} languages={g.languages} />
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
