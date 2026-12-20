import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getChild, getParentHealth, getParentObservations, type ParentObservations } from "@/lib/parent";
import { HealthAlerts } from "../../../school/health/form";
import { ExitLine, IncidentLine, VisitLine } from "../../../school/life/lists";
import { load, parentSession, termTone } from "../../common";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ChildPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="child" path="">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

const num = (n: number | null) => (n === null ? "—" : n.toFixed(2));

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  const g = dict.school.grades;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const id = Number((await params).id);
  const sp = await searchParams;
  const { key } = await parentSession(locale);
  const [res, obs, health] = await Promise.all([
    load(locale, t.noAccess, () => getChild(locale, key, id, typeof sp.term === "string" ? sp.term : undefined)),
    getParentObservations(locale, key, id).catch(() => null),
    getParentHealth(locale, key, id).catch(() => null),
  ]);
  if ("denied" in res) return res.denied;
  const c = res.data;
  const base = `/${locale}/parent/child/${c.id}`;
  return (
    <>
      <Link href={`/${locale}/parent`} className="text-sm text-brand-700 hover:underline"><span className="inline-block rtl:rotate-180">←</span> {t.tabs.home}</Link>
      <h1 className="mt-2 text-2xl font-bold">{c.name}</h1>
      {sp.done === "healthSaved" && <p role="status" className="mt-3 rounded-xl bg-success-100 px-4 py-2.5 text-sm text-success-700">{t.health.saved}</p>}
      <p className="mb-6 text-sm text-ink-500">
        {c.class_name ? <><bdi>{c.class_name}</bdi> · {c.level_name} · <bdi>{c.year_name}</bdi></> : t.noClass}
        {c.teacher && <> · {t.teacher} {c.teacher}</>}
      </p>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">{t.results}</h2>
            <nav className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
              {c.terms.map((r) => r.published ? (
                <Link key={r.term} href={`${base}?term=${r.term}`} aria-current={c.term === r.term ? "page" : undefined}
                  className={`rounded-lg px-3 py-1.5 ${c.term === r.term ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>{g.terms[r.term]}</Link>
              ) : <span key={r.term} className="cursor-default rounded-lg px-3 py-1.5 text-ink-500/60">{g.terms[r.term]}</span>)}
            </nav>
          </div>
          {!c.card || !c.term ? <p className="text-sm text-ink-500">{t.noResults}</p> : (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-x-8 gap-y-3">
                <div><p className="text-xs text-ink-500">{g.general}</p><p className={`text-2xl font-bold tabular-nums ${termTone(c.card.average)}`}><bdi>{num(c.card.average)} / 20</bdi></p></div>
                <div><p className="text-xs text-ink-500">{g.rank}</p><p className="text-lg font-semibold tabular-nums"><bdi>{c.card.rank ?? "—"} / {c.card.size}</bdi></p></div>
                {c.card.mention && <Badge tone="success">{g.mentions[c.card.mention]}</Badge>}
                <a href={`/${locale}/parent/report-card/${c.id}/${c.term}`} className="ms-auto rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{g.reportCard} (PDF)</a>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-ink-500">
                    <tr className="border-b border-sand-200">
                      <th className="py-2 text-start font-medium">{g.subject}</th>
                      {[1, 2, 3, 4].map((n) => <th key={n} className="px-1 py-2 text-center font-medium">{g.test.replace("{n}", String(n))}</th>)}
                      <th className="py-2 text-end font-medium">{g.average}</th>
                      <th className="py-2 text-end font-medium">{g.rank}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.card.subjects.map((s) => (
                      <tr key={s.name} className="border-b border-sand-100 last:border-0">
                        <td className="py-2">{s.name} <span className="text-xs text-ink-500">×{s.coefficient}</span></td>
                        {s.marks.map((m, i) => <td key={i} className="px-1 py-2 text-center tabular-nums">{m === null ? "—" : m.toFixed(2)}</td>)}
                        <td className={`py-2 text-end font-semibold tabular-nums ${termTone(s.average)}`}>{num(s.average)}</td>
                        <td className="py-2 text-end tabular-nums text-ink-500">{s.rank ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-ink-500">
                {g.classAverage} <span className="tabular-nums">{num(c.card.class_average)}</span>
                {c.card.best !== null && <> · {g.best} <span className="tabular-nums">{num(c.card.best)}</span></>}
              </p>
              {(c.card.competencies ?? []).length > 0 && (
                <div className="mt-4">
                  <h3 className="mb-1 text-sm font-semibold">{t.skills.title}</h3>
                  <p className="mb-2 text-xs text-ink-500">{t.skills.intro}</p>
                  {c.card.competencies!.map((b) => (
                    <div key={b.subject} className="mb-3">
                      <p className="text-xs font-semibold text-ink-500">{b.subject}</p>
                      <ul className="divide-y divide-sand-100 text-sm">
                        {b.items.map((i) => (
                          <li key={i.code} className="flex items-center justify-between gap-3 py-1.5">
                            <span>{i.name}</span>
                            <Badge tone={i.level === "3" ? "success" : i.level === "2" ? "brand" : i.level === "1" ? "warning" : "neutral"}>{t.skills.levels[i.level ?? "0"]}</Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              {c.card.remark && (
                <div className="mt-4 rounded-xl bg-sand-100 p-4 text-sm">
                  <p className="mb-1 text-xs font-semibold text-ink-500">{g.remark}</p>
                  <p>{c.card.remark}</p>
                </div>
              )}
            </>
          )}
        </Card>
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{dict.school.detail.attendance}</h2>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div><p className="text-xl font-bold tabular-nums">{c.absent}</p><p className="text-xs text-ink-500">{dict.school.detail.absent}</p></div>
            <div><p className={`text-xl font-bold tabular-nums ${c.unjustified > 0 ? "text-danger-700" : ""}`}>{c.unjustified}</p><p className="text-xs text-ink-500">{dict.school.detail.unjustified}</p></div>
            <div><p className="text-xl font-bold tabular-nums">{c.late}</p><p className="text-xs text-ink-500">{dict.school.detail.late}</p></div>
          </div>
          {c.absences.length === 0 ? <p className="text-sm text-ink-500">{dict.school.detail.noAbsences}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {c.absences.map((a, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span><bdi>{formatDate(a.date, locale)}</bdi>{a.reason && <span className="text-xs text-ink-500"> · {a.reason}</span>}</span>
                  <span className="flex gap-1">
                    <Badge tone={a.kind === "late" ? "warning" : "danger"}>{dict.school.attendance.statuses[a.kind]}</Badge>
                    {a.kind === "absent" && <Badge tone={a.justified ? "success" : "neutral"}>{a.justified ? dict.school.attendance.justified : dict.school.detail.unjustifiedOne}</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {c.unjustified > 0 && <p className="mt-3 text-xs text-ink-500">{t.justifyHelp}</p>}
        </Card>
      </div>
      {health && (
        <Card className="mt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="font-semibold">{dict.school.health.title}</h2>
              <p className="text-xs text-ink-500">{health.confirmed ? dict.school.health.confirmedOn.replace("{date}", formatDate(health.confirmed_on ?? "", locale)) : t.health.pleaseCheck}</p>
              {health.alerts.length > 0 ? <HealthAlerts alerts={health.alerts} severe={health.severe} /> : <p className="text-sm text-ink-500">{t.health.nothing}</p>}
            </div>
            <Link href={`${base}/health`} className={`rounded-xl px-4 py-2 text-sm font-semibold ${health.confirmed ? "bg-white ring-1 ring-sand-200 hover:bg-sand-100" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
              {health.confirmed ? t.health.edit : t.health.check}
            </Link>
          </div>
        </Card>
      )}
      {obs && <InClass t={t.inClass} locale={locale} obs={obs} />}
      {c.life && (c.life.incidents.length + c.life.exits.length + c.life.visits.length) > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold">{t.life.title}</h2>
          <p className="mb-4 mt-1 text-xs text-ink-500">{t.life.intro}</p>
          <div className="grid gap-6 md:grid-cols-3">
            {([["discipline", c.life.incidents.map((i) => <li key={i.id} className="py-2"><IncidentLine dict={dict} locale={locale} i={i} showPupil={false} /></li>)],
              ["exits", c.life.exits.map((e) => <li key={e.id} className="py-2"><ExitLine dict={dict} locale={locale} e={e} showPupil={false} /></li>)],
              ["infirmary", c.life.visits.map((v) => <li key={v.id} className="py-2"><VisitLine dict={dict} locale={locale} v={v} showPupil={false} /></li>)]] as const).map(([tab, rows]) => (
              <div key={tab}>
                <h3 className="mb-2 text-sm font-semibold">{dict.school.life.tabs[tab]}</h3>
                {rows.length === 0 ? <p className="text-sm text-ink-500">—</p> : <ul className="divide-y divide-sand-100 text-sm">{rows}</ul>}
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

/** What the teachers noticed during lessons: the good first, then the notes the family should know of. */
function InClass({ t, locale, obs }: { t: Dictionary["parent"]["inClass"]; locale: Locale; obs: ParentObservations }) {
  return (
    <Card className="mt-6">
      <h2 className="font-semibold">{t.title}</h2>
      <p className="mb-4 mt-1 text-xs text-ink-500">{t.intro}</p>
      {obs.positives.length === 0 && obs.notes.length === 0 ? <p className="text-sm text-ink-500">{t.none}</p> : (
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-success-700">{t.good}</h3>
            {obs.positives.length === 0 ? <p className="text-sm text-ink-500">—</p> : (
              <ul className="flex flex-col gap-2 text-sm">
                {obs.positives.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-xl bg-success-100/60 px-3 py-2">
                    <span aria-hidden className="text-lg">{p.icon}</span>
                    <span className="flex-1">{p.name}</span>
                    <span className="text-xs text-ink-500">{t.counts.replace("{week}", String(p.week)).replace("{period}", String(p.period))}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t.notes}</h3>
            {obs.notes.length === 0 ? <p className="text-sm text-ink-500">{t.noNotes}</p> : (
              <ul className="divide-y divide-sand-100 text-sm">
                {obs.notes.map((n) => (
                  <li key={n.id} className="flex items-start gap-2 py-2">
                    <span aria-hidden>{n.icon}</span>
                    <span className="flex-1">{n.name}{n.subject && <span className="text-xs text-ink-500"> · {n.subject}</span>}
                      {n.note && <span className="block text-xs text-ink-700">{n.note}</span>}</span>
                    <span className="text-xs text-ink-500"><bdi>{formatDate(n.date, locale)}</bdi></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
