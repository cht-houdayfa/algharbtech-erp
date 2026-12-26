import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getMarksAnalysis, getSetup, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../../common";
import { GradesNav } from "../nav";

export default async function AnalysisPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/grades/analysis">
      <SchoolTabs dict={dict} locale={locale} active="grades" />
      <h1 className="text-2xl font-bold">{t.grades.analysisTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{t.grades.analysisIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const n2 = (x: number | null) => (x === null ? "—" : x.toFixed(2));
const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x)} %`);

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const g = t.grades;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const term: Term = str(sp.term) === "2" ? "2" : "1";
  const level = /^\d{1,9}$/.test(str(sp.level)) ? Number(sp.level) : null;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getMarksAnalysis(locale, key, term, level), getSetup(locale, key)]));
  if ("denied" in res) return res.denied;
  const [a, setup] = res.data;
  const base = `/${locale}/school/grades/analysis`;
  return (
    <div className="flex flex-col gap-6">
      <GradesNav t={t} locale={locale} active="analysis" term={term} manager={setup.manager} />
      <form action={base} className="flex flex-wrap items-end gap-2">
        <label className="text-sm"><span className="mb-1 block text-ink-500">{g.term}</span>
          <select name="term" defaultValue={term} className={`${inputClass} w-40`}>
            <option value="1">{g.terms["1"]}</option><option value="2">{g.terms["2"]}</option>
          </select>
        </label>
        <label className="text-sm"><span className="mb-1 block text-ink-500">{g.level}</span>
          <select name="level" defaultValue={a.level_id ?? ""} className={`${inputClass} w-48`}>
            <option value="">{g.allLevels}</option>
            {a.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
      </form>

      <Card>
        <h2 className="mb-1 font-semibold">{g.riskTitle}</h2>
        <p className="mb-3 text-sm text-ink-500">{g.riskHelp}</p>
        {a.risks.length === 0 ? <p className="text-sm text-ink-500">{g.noRisk}</p> : (
          <ul className="divide-y divide-sand-100 text-sm">
            {a.risks.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><Link href={`/${locale}/school/students/${r.id}`} className="font-medium hover:underline">{r.name}</Link> <span className="text-ink-500">· {r.class}</span></span>
                <span className="flex flex-wrap items-center gap-2">
                  {r.reasons.map((x) => <Badge key={x} tone={x === "low" ? "danger" : "warning"}>{g.riskReasons[x]}</Badge>)}
                  <span className="tabular-nums" dir="ltr">{r.previous !== null ? `${n2(r.previous)} → ` : ""}{n2(r.average)} / {r.scale}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">{g.byClass}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 text-start font-medium">{t.students.class}</th>
                <th className="px-2 py-2 text-end font-medium">{g.average}</th>
                {term === "2" && <th className="px-2 py-2 text-end font-medium">{g.change}</th>}
                <th className="px-2 py-2 text-end font-medium">{g.successRate}</th>
                <th className="px-2 py-2 text-end font-medium">{g.bestLowest}</th>
                <th className="px-2 py-2 text-start font-medium">{g.distribution}</th>
                <th className="px-2 py-2 text-end font-medium">{g.validatedCol}</th>
              </tr>
            </thead>
            <tbody>
              {a.classes.map((c) => {
                const delta = c.average !== null && c.previous !== null ? c.average - c.previous : null;
                const most = Math.max(1, ...c.distribution);
                return (
                  <tr key={c.id} className="border-b border-sand-100 last:border-0">
                    <td className="py-2"><Link href={`/${locale}/school/grades/council?class=${c.id}&term=${term}`} className="font-medium hover:underline">{c.name}</Link> <span className="text-xs text-ink-500">{c.level_name} · /{c.scale}</span></td>
                    <td className="px-2 py-2 text-end font-semibold tabular-nums">{n2(c.average)}</td>
                    {term === "2" && <td className={`px-2 py-2 text-end tabular-nums ${delta !== null && delta < 0 ? "text-danger-700" : "text-ink-500"}`}><bdi dir="ltr">{delta === null ? "" : `${delta > 0 ? "+" : ""}${delta.toFixed(2)}`}</bdi></td>}
                    <td className="px-2 py-2 text-end tabular-nums">{pct(c.success)}</td>
                    <td className="px-2 py-2 text-end tabular-nums text-ink-500"><bdi dir="ltr">{n2(c.best)} · {n2(c.lowest)}</bdi></td>
                    <td className="px-2 py-2">
                      <span className="flex h-6 items-end gap-0.5" aria-label={c.distribution.join(" · ")} dir="ltr">
                        {c.distribution.map((n, i) => <span key={i} className={`w-2.5 rounded-sm ${i < 2 ? "bg-danger-700" : "bg-brand-500"}`} style={{ height: `${Math.max(n ? 15 : 4, (n / most) * 100)}%`, opacity: n ? 1 : 0.25 }} />)}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums">{c.validated} / {c.subjects}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-ink-500">{g.distributionHelp}</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">{g.bySubject}</h2>
          {a.subjects.length === 0 ? <p className="text-sm text-ink-500">{g.noData}</p> : (
            <ul className="flex flex-col gap-3 text-sm">
              {a.subjects.map((s) => (
                <li key={`${s.level_id}-${s.subject}`}>
                  <p className="font-medium">{s.subject} <span className="text-xs text-ink-500">{s.level_name}</span></p>
                  <ul className="mt-1 flex flex-wrap gap-2 text-xs">
                    {s.classes.map((c) => <li key={c.class} className="rounded-lg bg-sand-50 px-2 py-1"><bdi>{c.class}</bdi> · <span className="font-semibold tabular-nums">{n2(c.average)}</span> · {pct(c.success)}</li>)}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{g.byTeacher}</h2>
          {a.teachers.length === 0 ? <p className="text-sm text-ink-500">{g.noData}</p> : (
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500"><tr className="border-b border-sand-200"><th className="py-2 text-start font-medium">{g.teacher}</th><th className="py-2 text-start font-medium">{g.subject}</th><th className="py-2 text-end font-medium">{g.average}</th><th className="py-2 text-end font-medium">{g.successRate}</th></tr></thead>
              <tbody>
                {a.teachers.map((x, i) => (
                  <tr key={i} className="border-b border-sand-100 last:border-0">
                    <td className="py-2">{x.teacher}</td>
                    <td className="py-2">{x.subject} <span className="text-xs text-ink-500"><bdi>{x.class}</bdi></span></td>
                    <td className="py-2 text-end font-semibold tabular-nums">{n2(x.average)}</td>
                    <td className="py-2 text-end tabular-nums">{pct(x.success)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-xs text-ink-500">{g.byTeacherHelp}</p>
        </Card>
      </div>
    </div>
  );
}
