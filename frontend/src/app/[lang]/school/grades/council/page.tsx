import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getCouncil, getSetup, type Term } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { PublishForm } from "../forms";
import { ClassTermPicker, GradesNav } from "../nav";
import { DISTINCTION_TONE } from "@/lib/school-query";
import { CloseCouncilForm, CouncilForm } from "./forms";

const BANDS = ["< 8", "8 – 10", "10 – 12", "12 – 14", "14 – 16", "≥ 16"];
const STATE_TONE = { open: "neutral", submitted: "brand", validated: "success" } as const;

export default async function CouncilPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/grades/council">
      <SchoolTabs dict={dict} locale={locale} active="grades" />
      <h1 className="text-2xl font-bold">{t.grades.councilTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{t.grades.councilIntro}</p>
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
  const term: Term = str(sp.term) === "2" ? "2" : "1";
  const { key } = await requireSession(locale);
  const setupRes = await guarded(locale, t.noAccess, () => getSetup(locale, key));
  if ("denied" in setupRes) return setupRes.denied;
  const { classes, manager } = setupRes.data;
  if (classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  const cls = classes.find((c) => String(c.id) === str(sp.class)) ?? classes[0];
  const res = await guarded(locale, t.noAccess, () => getCouncil(locale, key, cls.id, term));
  if ("denied" in res) return res.denied;
  const c = res.data;
  const s = c.stats;
  const n2 = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x.toFixed(2));
  const pct = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${Math.round(x)} %`);
  const closed = c.council.state === "closed";
  const waiting = c.markbooks.filter((b) => b.has_marks && b.state !== "validated");
  const dist = s.distribution ?? [];
  const most = Math.max(1, ...dist);
  return (
    <div className="flex flex-col gap-6">
      <GradesNav t={t} locale={locale} active="council" classId={cls.id} term={term} manager={manager} />
      <DoneNote t={t} done={sp.done} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ClassTermPicker t={t} action={`/${locale}/school/grades/council`} classes={classes} classId={cls.id} term={term} />
        <a href={`/${locale}/school/grades/council/pdf?class=${cls.id}&term=${term}&doc=${locale}`} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{g.minutesPdf}</a>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Badge tone={closed ? "success" : "neutral"}>{closed ? g.councilClosed : g.councilDraft}</Badge>
            {closed && c.council.closed_by && <span className="text-ink-500">{g.closedBy.replace("{name}", c.council.closed_by).replace("{date}", c.council.closed_on ? formatDate(c.council.closed_on.slice(0, 10), locale) : "")}</span>}
          </div>
          {c.can_close && <CloseCouncilForm t={t} locale={locale} council={c} />}
        </div>
        <ul className="mt-4 flex flex-wrap gap-2 text-xs">
          {c.markbooks.map((b) => (
            <li key={b.id} className="flex items-center gap-1.5 rounded-lg bg-sand-50 px-2.5 py-1.5">
              <span>{b.name}</span>{b.has_marks ? <Badge tone={STATE_TONE[b.state]}>{g.states[b.state]}</Badge> : <span className="text-ink-500">{g.noMarks}</span>}
            </li>
          ))}
        </ul>
        {waiting.length > 0 && <p className="mt-3 text-sm text-warning-700">{g.waitingValidation.replace("{subjects}", waiting.map((b) => b.name).join(locale === "ar" ? "، " : ", "))}</p>}
        {c.published !== undefined && (
          <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm ${c.published ? "bg-success-100 text-success-700" : "bg-sand-100 text-ink-700"}`}>
            <p>{c.published ? g.publishedNote : g.unpublishedNote}</p>
            {c.can_publish && <PublishForm t={t} locale={locale} classId={cls.id} term={term} published={c.published} />}
          </div>
        )}
      </Card>

      {c.pupils.length === 0 ? <Card><p className="text-sm text-ink-500">{t.students.none}</p></Card> : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            {[[g.classAverage, `${n2(s.class_average)} / ${c.scale}`], [g.successRate, pct(s.success)], [g.bestLowest, `${n2(s.best)} · ${n2(s.lowest)}`], [g.withAverage, String(s.count ?? 0)]].map(([label, value]) => (
              <Card key={label}><p className="text-xs text-ink-500">{label}</p><p className="mt-1 text-xl font-bold tabular-nums" dir="ltr">{value}</p></Card>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="mb-3 font-semibold">{g.distribution}</h2>
              <ul className="flex flex-col gap-2 text-sm">
                {dist.map((n, i) => (
                  <li key={i} className="flex items-center gap-3">
                    <span className="w-20 shrink-0 tabular-nums text-ink-500" dir="ltr">{BANDS[i]}</span>
                    <span className="h-3 rounded-full bg-brand-500" style={{ width: `${(n / most) * 70}%`, minWidth: n ? "0.5rem" : 0 }} />
                    <span className="tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-500">{g.distributionHelp}</p>
              {s.distinctions && (
                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  {(Object.entries(s.distinctions) as [keyof typeof DISTINCTION_TONE, number][]).filter(([, n]) => n > 0).map(([d, n]) => (
                    <Badge key={d} tone={DISTINCTION_TONE[d]}>{g.distinctions[d]} · {n}</Badge>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold">{g.bySubject}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-ink-500"><tr className="border-b border-sand-200"><th className="py-2 text-start font-medium">{g.subject}</th><th className="py-2 text-end font-medium">{g.average}</th><th className="py-2 text-end font-medium">{g.successRate}</th><th className="py-2 text-end font-medium">{g.bestLowest}</th></tr></thead>
                  <tbody>
                    {c.subjects.map((x) => (
                      <tr key={x.id} className="border-b border-sand-100 last:border-0">
                        <td className="py-2">{x.name} <span className="text-xs text-ink-500">×{x.coefficient}</span></td>
                        <td className="py-2 text-end font-semibold tabular-nums">{n2(x.average)}</td>
                        <td className="py-2 text-end tabular-nums">{pct(x.success)}</td>
                        <td className="py-2 text-end tabular-nums text-ink-500"><bdi dir="ltr">{n2(x.best)} · {n2(x.lowest)}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
          <Card>
            <h2 className="mb-1 font-semibold">{g.councilSheet}</h2>
            <p className="mb-4 text-sm text-ink-500">{closed ? g.councilClosedHelp : g.councilSheetHelp}</p>
            <CouncilForm key={`${cls.id}-${term}-${c.council.state}`} t={t} locale={locale} council={c} />
          </Card>
        </>
      )}
    </div>
  );
}
