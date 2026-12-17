import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolLife } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { DecideForm, ExitBackButton, ExitForm, IncidentForm, VisitForm } from "./forms";
import { ExitLine, IncidentLine, VisitLine } from "./lists";

const TABS = ["discipline", "exits", "infirmary"] as const;

export default async function LifePage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.life;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/life">
      <SchoolTabs dict={dict} locale={locale} active="life" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.life;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const tab = TABS.find((x) => x === str(sp.tab)) ?? "discipline";
  const studentId = Number(str(sp.student)) || 0;
  const res = await guarded(locale, t.noAccess, () => getSchoolLife(locale, key, { studentId: studentId || undefined }));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/life`;
  const back = `${base}?tab=${tab}${studentId ? `&student=${studentId}` : ""}`;
  const pupil = studentId ? d.pupils.find((p) => p.id === studentId) : undefined;
  const list = "flex flex-col divide-y divide-sand-100 [&>li]:py-3";
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <nav className="flex w-fit flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
        {TABS.map((x) => (
          <Link key={x} href={`${base}?tab=${x}${studentId ? `&student=${studentId}` : ""}`} aria-current={x === tab ? "page" : undefined}
            className={`rounded-lg px-4 py-1.5 ${x === tab ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
            {k.tabs[x]}{x === "discipline" && d.pending.length > 0 && <span className="ms-1.5 rounded-full bg-warning-100 px-1.5 text-xs font-semibold text-warning-700">{d.pending.length}</span>}
          </Link>
        ))}
      </nav>
      {pupil && (
        <p className="text-sm">{k.onlyPupil.replace("{name}", pupil.name)} <Link href={`${base}?tab=${tab}`} className="font-semibold text-brand-700 hover:underline">{k.allPupils}</Link></p>
      )}
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="flex flex-col gap-5 xl:col-span-3">
          {tab === "discipline" && (
            <>
              {d.repeat.length > 0 && (
                <Card className="bg-warning-100/50 ring-warning-500/30">
                  <h2 className="mb-2 font-semibold">{k.repeatTitle.replace("{n}", String(d.repeat_min)).replace("{days}", String(d.repeat_days))}</h2>
                  <ul className="flex flex-wrap gap-2 text-sm">
                    {d.repeat.map((r) => (
                      <li key={r.student_id}><Link href={`${base}?tab=discipline&student=${r.student_id}`} className="rounded-lg bg-white px-3 py-1 ring-1 ring-sand-200 hover:ring-brand-500"><bdi>{r.student_name}</bdi> · {r.count}</Link></li>
                    ))}
                  </ul>
                </Card>
              )}
              <Card>
                <h2 className="mb-1 font-semibold">{k.pendingTitle}</h2>
                <p className="mb-2 text-sm text-ink-500">{k.pendingHelp}</p>
                {d.pending.length === 0 ? <p className="text-sm text-ink-500">{k.noPending}</p> : (
                  <ul className={list}>
                    {d.pending.map((i) => (
                      <li key={i.id} className="flex flex-col gap-2">
                        <IncidentLine dict={dict} locale={locale} i={i} />
                        <DecideForm t={t} locale={locale} back={back} incident={i} measures={d.measures} today={d.today} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card>
                <h2 className="mb-2 font-semibold">{k.recentIncidents}</h2>
                {d.incidents.filter((i) => i.state !== "reported").length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
                  <ul className={list}>
                    {d.incidents.filter((i) => i.state !== "reported").map((i) => (
                      <li key={i.id}>
                        <IncidentLine dict={dict} locale={locale} i={i} />
                        {i.state === "dismissed" && <p className="mt-1 text-xs text-ink-500">{k.states.dismissed}</p>}
                        <details className="mt-1 text-sm"><summary className="cursor-pointer text-xs font-semibold text-brand-700">{k.changeDecision}</summary>
                          <div className="mt-2"><DecideForm t={t} locale={locale} back={back} incident={i} measures={d.measures} today={d.today} /></div>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          )}
          {tab === "exits" && (
            <Card>
              <h2 className="mb-2 font-semibold">{k.recentExits}</h2>
              {d.exits.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
                <ul className={list}>
                  {d.exits.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1"><ExitLine dict={dict} locale={locale} e={e} /></div>
                      {!e.back_at && e.out_at.slice(0, 10) === d.today && <ExitBackButton t={t} locale={locale} back={back} exit={e.id} />}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {tab === "infirmary" && (
            <Card>
              <h2 className="mb-2 font-semibold">{k.recentVisits}</h2>
              {d.visits.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
                <ul className={list}>{d.visits.map((v) => <li key={v.id}><VisitLine dict={dict} locale={locale} v={v} /></li>)}</ul>
              )}
            </Card>
          )}
        </div>
        <Card className="h-fit xl:col-span-2">
          <h2 className="mb-1 font-semibold">{k.formTitles[tab]}</h2>
          <p className="mb-4 text-sm text-ink-500">{k.formHelps[tab]}</p>
          {tab === "discipline" && <IncidentForm t={t} locale={locale} back={back} pupils={d.pupils} kinds={d.kinds} today={d.today} />}
          {tab === "exits" && <ExitForm t={t} locale={locale} back={back} pupils={d.pupils} reasons={d.reasons} relations={d.relations} />}
          {tab === "infirmary" && <VisitForm t={t} locale={locale} back={back} pupils={d.pupils} actions={d.actions} />}
        </Card>
      </div>
    </div>
  );
}
