import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getAssessmentSettings } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { GradesNav } from "../nav";
import { DeadlinesForm, LevelForm, RulesForm } from "./forms";

export default async function AssessmentSettingsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/grades/settings">
      <SchoolTabs dict={dict} locale={locale} active="grades" />
      <h1 className="text-2xl font-bold">{t.grades.settingsTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{t.grades.settingsIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const g = t.grades;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getAssessmentSettings(locale, key));
  if ("denied" in res) return res.denied;
  const s = res.data;
  const off = !s.manager;
  return (
    <div className="flex flex-col gap-6">
      <GradesNav t={t} locale={locale} active="settings" manager />
      <DoneNote t={t} done={sp.done} />
      {off && <p className="rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink-700">{g.settingsReadOnly}</p>}
      <Card>
        <h2 className="mb-1 font-semibold">{g.levelsTitle}</h2>
        <p className="mb-4 text-sm text-ink-500">{g.levelsHelp}</p>
        {s.levels.length === 0 ? <p className="text-sm text-ink-500">{t.classes.none}</p> : (
          <ul className="flex flex-col divide-y divide-sand-100">
            {s.levels.map((l) => (
              <li key={l.id} className="py-4 first:pt-0 last:pb-0">
                <h3 className="mb-3 text-sm font-semibold">{l.name} <span className="font-normal text-ink-500">· {g.outOf.replace("{n}", String(l.effective_scale))}</span></h3>
                <LevelForm t={t} locale={locale} level={l} disabled={off} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="mb-1 font-semibold">{g.deadlinesTitle}</h2>
        <p className="mb-4 text-sm text-ink-500">{g.deadlinesHelp}</p>
        <ul className="flex flex-col gap-4">
          {s.years.map((y) => (
            <li key={y.id}><h3 className="mb-2 text-sm font-semibold"><bdi>{y.name}</bdi></h3><DeadlinesForm t={t} locale={locale} year={y} disabled={off} /></li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2 className="mb-4 font-semibold">{g.rulesTitle}</h2>
        <RulesForm t={t} locale={locale} rules={s.rules} disabled={off} />
      </Card>
    </div>
  );
}
