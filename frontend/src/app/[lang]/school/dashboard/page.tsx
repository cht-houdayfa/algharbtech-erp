import Link from "next/link";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getDashboard, type DashboardClass } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "../common";
import { UpcomingCalendar } from "../calendar/common";
import { FeesChart } from "./fees-chart";

export default async function DashboardPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/dashboard">
      <SchoolTabs dict={dict} locale={locale} active="dashboard" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

const pct = (v: number | null | undefined, locale: Locale) => (v === null || v === undefined ? "—" : formatPercent(v / 100, locale));
const tone = (v: number | null, good: number, bad: number, higherIsBetter = true) => {
  if (v === null) return "text-ink-500";
  const ok = higherIsBetter ? v >= good : v <= good;
  const ko = higherIsBetter ? v < bad : v > bad;
  return ok ? "text-success-700" : ko ? "text-danger-700" : "text-warning-700";
};

function Tile({ label, value, sub, href, className = "" }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; className?: string }) {
  const body = (
    <>
      <p className="text-xs text-ink-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${className}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-ink-500">{sub}</p>}
    </>
  );
  return href
    ? <Link href={href} className="rounded-card bg-white p-5 ring-1 ring-sand-200 hover:ring-brand-500">{body}</Link>
    : <Card>{body}</Card>;
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.school;
  const k = t.dashboard;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getDashboard(locale, key));
  if ("denied" in res) return res.denied;
  const d = res.data;
  if (!d.year || !d.kpis) return <Card><p className="text-sm text-ink-500">{t.overview.noYear}</p></Card>;
  const x = d.kpis;
  const base = `/${locale}/school`;
  const money = (n: number) => <bdi>{formatMoney(n, d.currency, locale)}</bdi>;
  const monthFmt = new Intl.DateTimeFormat(`${localeMeta[locale].intl}-u-nu-latn`, { month: "short" });
  const months = (d.months ?? []).filter((m) => m.month <= (d.today ?? "")).map((m) => ({ ...m, label: monthFmt.format(new Date(`${m.month}T00:00:00`)) }));
  const fill = x.capacity ? Math.round((x.students / x.capacity) * 100) : null;
  const term = d.term ? t.grades.terms[d.term] : "";
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">{k.title}</h1>
        <p className="mt-1 text-sm text-ink-500">
          <bdi>{d.year.name}</bdi> · <bdi>{formatDate(d.today ?? "", locale)}</bdi>
        </p>
      </div>
      {d.day_off && <p role="status" className="rounded-xl bg-success-100 px-4 py-3 text-sm font-semibold text-success-700">{dict.school.calendar.dayOff.replace("{name}", d.day_off)}</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label={k.pupils} value={<>{x.students} <span className="text-base font-normal text-ink-500">/ {x.capacity}</span></>}
          sub={<>{k.fill.replace("{p}", fill === null ? "—" : String(fill))} · {k.families.replace("{n}", String(x.families))}</>} href={`${base}/classes`} />
        <Tile label={k.collection} value={pct(x.collection_rate, locale)} className={tone(x.collection_rate, 90, 75)}
          sub={<>{money(x.collected)} / {money(x.billed)}</>} href={`${base}/billing`} />
        <Tile label={k.overdue} value={money(x.overdue)} className={x.overdue > 0 ? "text-danger-700" : "text-success-700"}
          sub={<>{k.receivable} {money(x.receivable)}</>} href={`${base}/families`} />
        <Tile label={k.absence} value={pct(x.absence_rate, locale)} className={tone(x.absence_rate, 3, 8, false)}
          sub={k.unjustified.replace("{n}", String(x.unjustified))} href={`${base}/attendance`} />
        <Tile label={`${k.average} · ${term}`} value={x.average === null ? "—" : <bdi>{x.average.toFixed(2)} / 20</bdi>}
          className={x.average === null ? "" : x.average >= (d.pass_average ?? 10) ? "text-success-700" : "text-danger-700"}
          sub={<>{k.passRate} {pct(x.pass_rate, locale)} · {k.below.replace("{n}", String(x.below))}</>} href={`${base}/grades`} />
        <Tile label={k.diary} value={pct(x.diary_rate, locale)} className={tone(x.diary_rate, 80, 50)}
          sub={k.homework.replace("{n}", String(x.homework))} href={`${base}/diary`} />
        <Tile label={k.rollsToday} value={<>{x.rolls_today} <span className="text-base font-normal text-ink-500">/ {x.classes}</span></>}
          className={x.rolls_today < x.classes ? "text-warning-700" : "text-success-700"} href={`${base}/attendance`} />
        <Tile label={k.inbox} value={<>{x.unread} <span className="text-base font-normal text-ink-500">· {x.admissions}</span></>}
          sub={k.inboxSub.replace("{m}", String(x.unread)).replace("{a}", String(x.admissions))} href={`${base}/messages`} />
        {d.contracts && (
          <Tile label={`${k.contracts} · ${d.contracts.year}`}
            value={<>{d.contracts.signed} <span className="text-base font-normal text-ink-500">/ {d.contracts.signed + d.contracts.sent + d.contracts.missing}</span></>}
            className={d.contracts.sent + d.contracts.missing > 0 ? "text-warning-700" : "text-success-700"}
            sub={k.contractsSub.replace("{s}", String(d.contracts.sent)).replace("{m}", String(d.contracts.missing))} href={`${base}/contracts`} />
        )}
        {d.cheques && (
          <Tile label={k.cheques} value={d.cheques.due + d.cheques.week}
            className={d.cheques.bounced > 0 ? "text-danger-700" : ""}
            sub={k.chequesSub.replace("{amount}", formatMoney(d.cheques.due_amount + d.cheques.week_amount, d.currency, locale)).replace("{b}", String(d.cheques.bounced))}
            href={`${base}/cheques`} />
        )}
        {d.marks && d.marks.books > 0 && (
          <Tile label={`${k.marks} · ${t.grades.terms[d.marks.term]}`} value={<>{d.marks.validated} <span className="text-base font-normal text-ink-500">/ {d.marks.books}</span></>}
            className={d.marks.validated < d.marks.books ? "text-warning-700" : "text-success-700"}
            sub={k.marksSub.replace("{s}", String(d.marks.submitted)).replace("{r}", String(d.marks.risks))} href={`${base}/grades/analysis?term=${d.marks.term}`} />
        )}
        {d.documents && (
          <Tile label={k.documents} value={d.documents.open} className={d.documents.overdue > 0 ? "text-danger-700" : ""}
            sub={k.documentsSub.replace("{n}", String(d.documents.overdue))} href={`${base}/documents`} />
        )}
      </div>
      {(d.upcoming?.length ?? 0) > 0 && <Card><UpcomingCalendar dict={dict} locale={locale} entries={d.upcoming!} /></Card>}
      <Card>
        <h2 className="mb-3 font-semibold">{k.feesTitle}</h2>
        <FeesChart locale={locale} currency={d.currency} months={months}
          labels={{ billed: k.billed, collected: k.collected, rate: k.collection, empty: k.noFees }} />
      </Card>
      {d.collected_by_kind && d.collected_by_kind.kinds.length > 0 && (() => {
        const kinds = d.collected_by_kind.kinds;
        const top = Math.max(...kinds.map((x) => x.amount));
        return (
          <Card>
            <h2 className="font-semibold">{k.byKindTitle}</h2>
            <p className="mb-3 mt-1 text-xs text-ink-500">{k.byKindHelp}</p>
            <ul className="flex flex-col gap-2 text-sm">
              {kinds.map((x) => (
                <li key={x.kind} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3">
                  <span>{x.kind === "other" ? t.pay.otherFees : t.fees[x.kind]}</span>
                  <span className="h-2.5 rounded-full bg-brand-600" style={{ width: `${Math.max(2, (x.amount / top) * 100)}%` }} />
                  <span className="tabular-nums"><bdi>{formatMoney(x.amount, d.currency, locale)}</bdi></span>
                </li>
              ))}
            </ul>
          </Card>
        );
      })()}
      {(d.by_kind_year ?? []).length > 0 && (() => {
        const rows = d.by_kind_year!;
        const sum = (f: "billed" | "collected" | "due" | "overdue") => rows.reduce((total, r) => total + r[f], 0);
        const all = [...rows.map((r) => ({ ...r, label: r.kind === "other" ? t.pay.otherFees : t.fees[r.kind] })),
          { kind: "total", label: k.yearTotal, billed: sum("billed"), collected: sum("collected"), due: sum("due"), overdue: sum("overdue"), late: [] }];
        return (
          <Card>
            <h2 className="font-semibold">{k.yearByKindTitle}</h2>
            <p className="mb-2 mt-1 text-xs text-ink-500">{k.yearByKindHelp}</p>
            <ul className="divide-y divide-sand-100 text-sm">
              {all.map((r) => (
                <li key={r.kind} className={`py-2.5 sm:grid sm:grid-cols-[10rem_1fr] sm:items-center ${r.kind === "total" ? "font-semibold" : ""}`}>
                  <p className="font-medium">{r.label}</p>
                  <dl className="mt-1 grid grid-cols-2 gap-2 sm:mt-0 sm:grid-cols-4">
                    {([["billed", k.yearBilled], ["collected", k.yearCollected], ["due", k.yearDue], ["overdue", k.yearOverdue]] as const).map(([field, label]) => (
                      <div key={field} className="min-w-0">
                        <dt className="text-xs font-normal text-ink-500">{label}</dt>
                        <dd className={`text-xs tabular-nums sm:text-sm ${field === "overdue" && r.overdue > 0 ? "text-danger-700" : ""}`}><bdi>{formatMoney(r[field], d.currency, locale)}</bdi></dd>
                      </div>
                    ))}
                  </dl>
                  {r.late.length > 0 && (
                    <details className="mt-2 sm:col-start-2">
                      <summary className="cursor-pointer text-xs font-semibold text-brand-700">{k.yearLate.replace("{n}", String(r.late.length))}</summary>
                      <ul className="mt-1.5 flex max-h-72 flex-col gap-1 overflow-y-auto rounded-lg bg-sand-50 px-2.5 py-2 text-xs">
                        {r.late.map((x) => (
                          <li key={x.family_id} className="flex justify-between gap-3">
                            <Link href={`/${locale}/school/families/${x.family_id}`} className="text-brand-700 hover:underline">{x.family}</Link>
                            <span className="flex items-center gap-2 whitespace-nowrap">
                              <span className="tabular-nums"><bdi>{formatMoney(x.amount, d.currency, locale)}</bdi></span>
                              <Link href={`/${locale}/school/families/${x.family_id}#remind`} className="rounded-lg px-2 py-0.5 font-semibold text-brand-700 ring-1 ring-brand-100 hover:bg-brand-50">{k.remind}</Link>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })()}
      <Card className="overflow-x-auto p-0">
        <h2 className="px-5 pt-5 font-semibold">{k.classesTitle}</h2>
        <p className="px-5 pb-3 text-xs text-ink-500">
          {k.window.replace("{start}", formatDate(d.window?.start ?? "", locale)).replace("{end}", formatDate(d.window?.end ?? "", locale))}
        </p>
        <ClassTable dict={dict} locale={locale} rows={d.classes ?? []} currency={d.currency} pass={d.pass_average ?? 10} />
      </Card>
      <div className="grid gap-6 lg:grid-cols-3">
        {d.promises && (
          <Card>
            <h2 className="mb-1 font-semibold">{k.promises}</h2>
            <p className="mb-2 text-xs text-ink-500">{k.promisesHelp.replace("{n}", String(d.promises.upcoming))}</p>
            {d.promises.broken.length + d.promises.today.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
              <ul className="divide-y divide-sand-100 text-sm">
                {[...d.promises.broken, ...d.promises.today].map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                    <span><Link href={`${base}/families/${p.family_id}#remind`} className="font-semibold text-brand-700 hover:underline">{p.family}</Link>
                      <span className={`block text-xs ${p.status === "broken" ? "text-danger-700" : "text-warning-700"}`}>
                        {p.status === "broken" ? k.promiseBroken.replace("{date}", formatDate(p.date, locale)) : k.promiseToday}
                      </span></span>
                    <span className="font-semibold tabular-nums">{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        <Card>
          <h2 className="mb-3 font-semibold">{k.lateFamilies}</h2>
          {(d.late_families ?? []).length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {d.late_families!.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`${base}/families/${f.id}`} className="font-semibold text-brand-700 hover:underline">{f.name}</Link>
                  <span className="font-semibold tabular-nums text-danger-700">{money(f.overdue)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-1 font-semibold">{k.atRisk}</h2>
          <p className="mb-2 text-xs text-ink-500">{k.atRiskHelp.replace("{avg}", String(d.pass_average ?? 10)).replace("{term}", term)}</p>
          {(d.at_risk ?? []).length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {d.at_risk!.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <span><Link href={`${base}/students/${p.id}`} className="font-semibold text-brand-700 hover:underline">{p.name}</Link> <span className="text-xs text-ink-500">(<bdi>{p.class_name}</bdi>)</span></span>
                  <span className="font-semibold tabular-nums text-danger-700"><bdi>{p.average.toFixed(2)}</bdi></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-1 font-semibold">{k.obsAlerts}</h2>
          <p className="mb-2 text-xs text-ink-500">{k.obsAlertsHelp}</p>
          {(d.obs_alerts ?? []).length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {d.obs_alerts!.map((a) => (
                <li key={`${a.kind}-${a.student_id}-${a.kind === "homework" ? a.subject : ""}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><Link href={`${base}/observations?pupil=${a.student_id}`} className="font-semibold text-brand-700 hover:underline">{a.name}</Link> <span className="text-xs text-ink-500">(<bdi>{a.class_name}</bdi>)</span></span>
                  <span className="text-xs text-warning-700">
                    {a.kind === "homework" ? k.alertHomework.replace("{n}", String(a.count)).replace("{subject}", a.subject)
                      : a.since ? k.alertUnobservedSince.replace("{date}", a.since) : k.alertUnobserved}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{k.absentees}</h2>
          {(d.absentees ?? []).length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {d.absentees!.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <span><Link href={`${base}/students/${p.id}`} className="font-semibold text-brand-700 hover:underline">{p.name}</Link> <span className="text-xs text-ink-500">(<bdi>{p.class_name}</bdi>)</span></span>
                  <span className="text-xs text-ink-500">{t.attendance.counts.replace("{absent}", String(p.absent)).replace("{late}", String(p.late))}
                    {p.unjustified > 0 && <span className="ms-1 font-semibold text-danger-700">· {k.unjustified.replace("{n}", String(p.unjustified))}</span>}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function ClassTable({ dict, locale, rows, currency, pass }: { dict: Dictionary; locale: Locale; rows: DashboardClass[]; currency: string; pass: number }) {
  const k = dict.school.dashboard;
  const base = `/${locale}/school`;
  const th = "px-3 py-2 text-start font-medium whitespace-nowrap";
  return (
    <table className="w-full min-w-[56rem] text-sm">
      <thead className="bg-sand-50 text-xs text-ink-500">
        <tr>
          <th className={`${th} ps-5`}>{dict.school.students.class}</th>
          <th className={th}>{k.pupils}</th>
          <th className={th}>{k.collection}</th>
          <th className={th}>{k.overdue}</th>
          <th className={th}>{k.absence}</th>
          <th className={th}>{k.average}</th>
          <th className={th}>{k.passRate}</th>
          <th className={th}>{k.diary}</th>
          <th className={`${th} pe-5`}>{k.rollToday}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-sand-100">
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="px-3 py-2.5 ps-5">
              <Link href={`${base}/classes`} className="whitespace-nowrap font-semibold"><bdi>{r.name}</bdi></Link>
              {r.teacher && <span className="block text-xs text-ink-500">{r.teacher}</span>}
            </td>
            <td className="px-3 tabular-nums">{r.students} / {r.capacity}</td>
            <td className={`px-3 tabular-nums ${tone(r.collection_rate, 90, 75)}`}>{pct(r.collection_rate, locale)}</td>
            <td className={`px-3 tabular-nums ${r.overdue > 0 ? "text-danger-700" : "text-ink-500"}`}><bdi>{r.overdue > 0 ? formatMoney(r.overdue, currency, locale) : "—"}</bdi></td>
            <td className="px-3 tabular-nums">
              <Link href={`${base}/attendance?class=${r.id}`} className={`${tone(r.absence_rate, 3, 8, false)} hover:underline`}>{pct(r.absence_rate, locale)}</Link>
              {r.unjustified > 0 && <span className="ms-1 text-xs text-danger-700">({r.unjustified})</span>}
            </td>
            <td className={`px-3 tabular-nums ${r.average === null ? "text-ink-500" : r.average >= pass ? "text-success-700" : "text-danger-700"}`}>
              <bdi>{r.average === null ? "—" : r.average.toFixed(2)}</bdi>
            </td>
            <td className={`px-3 tabular-nums ${tone(r.pass_rate, 80, 60)}`}>{pct(r.pass_rate, locale)}</td>
            <td className="px-3 tabular-nums">
              <Link href={`${base}/diary?class=${r.id}`} className={`${tone(r.diary_planned ? (100 * r.diary_covered) / r.diary_planned : null, 80, 50)} hover:underline`}>
                {r.diary_planned ? `${r.diary_covered} / ${r.diary_planned}` : "—"}
              </Link>
            </td>
            <td className="px-3 pe-5">{r.roll_today ? <span className="text-success-700">✓</span> : <span className="text-warning-700">{k.missing}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
