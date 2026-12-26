import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getReenrolment, getYearEnd, type Decision } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../common";
import { DECISION_TONE } from "@/lib/school-query";
import { DecisionsForm, ReenrolBillForm, ReenrolForm, ReopenForm, StartYearForm } from "./forms";

export default async function YearEndPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/year-end">
      <SchoolTabs dict={dict} locale={locale} active="yearEnd" />
      <h1 className="text-2xl font-bold">{t.yearEnd.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.yearEnd.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const num = (v: string | string[] | undefined) => (/^\d{1,9}$/.test(str(v)) ? Number(v) : null);

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getYearEnd(locale, key, num(sp.year)));
  if ("denied" in res) return res.denied;
  const data = res.data;
  const year = data.year;
  if (!year) return <Card><p className="text-sm text-ink-500">{t.yearEnd.noYear}</p></Card>;
  const closed = year.state === "closed";
  const unset = data.unset_levels ?? [];
  const plan = closed ? (await guarded(locale, t.noAccess, () => getReenrolment(locale, key, year.id, num(sp.to)))) : null;
  const reenrol = plan && "data" in plan ? plan.data : null;
  const money = (n: number) => formatMoney(n, data.currency, locale);
  const done = str(sp.done);
  const doneText = (t.yearEnd.done as Record<string, string>)[done]?.replace("{n}", String(num(sp.n) ?? 0));
  const pupils = data.classes.reduce((n, c) => n + c.pupils.length, 0);

  return (
    <div className="flex flex-col gap-6">
      {doneText && <p role="status" className="rounded-xl bg-success-100 px-4 py-3 text-sm text-success-700">{doneText}</p>}

      <div className="flex flex-wrap items-end gap-3">
        <form action={`/${locale}/school/year-end`} className="flex items-end gap-2">
          <label className="text-sm"><span className="mb-1 block text-ink-500">{t.setup.yearName}</span>
            <select name="year" defaultValue={year.id} className={`${inputClass} w-44`}>
              {data.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
            </select>
          </label>
          <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
        </form>
        <Badge tone={closed ? "neutral" : "success"}>{closed ? t.yearEnd.closedOn.replace("{date}", year.closed_on ? formatDate(year.closed_on, locale) : "") : t.yearEnd.open}</Badge>
        <span className="text-sm text-ink-500">{t.yearEnd.passAverage.replace("{n}", data.pass_average.toFixed(2))}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-5">
        {(["promoted", "repeat", "graduated", "left", "undecided"] as const).map((k) => (
          <Card key={k} className="py-4">
            <p className="text-xs text-ink-500">{k === "undecided" ? t.yearEnd.undecided : t.yearEnd.decisions[k as Decision]}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{data.counts[k] ?? 0}</p>
          </Card>
        ))}
      </div>

      {!closed && unset.length > 0 && (
        <div className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
          <p className="font-semibold">{t.yearEnd.unsetTitle.replace("{levels}", unset.join(locale === "ar" ? "، " : ", "))}</p>
          <p>{t.yearEnd.unsetHelp} {data.manager
            ? <Link href={`/${locale}/school/classes?order=1#levels`} className="font-semibold underline">{t.yearEnd.unsetLink}</Link>
            : t.yearEnd.unsetAsk}</p>
        </div>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">{t.yearEnd.council}</h2>
            <p className="text-sm text-ink-500">{closed ? t.yearEnd.closedHelp : t.yearEnd.councilHelp}</p>
          </div>
          {closed && data.manager && <ReopenForm t={t} locale={locale} yearId={year.id} />}
        </div>
        {pupils === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : closed ? (
          <div className="flex flex-col gap-6">
            {data.classes.map((cls) => (
              <section key={cls.id}>
                <h3 className="mb-2 font-semibold">{cls.name} <span className="text-sm font-normal text-ink-500">· {cls.level_name}</span></h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-ink-500">
                      <tr className="border-b border-sand-200">
                        <th className="py-2 text-start font-medium">{t.grades.rank}</th>
                        <th className="py-2 text-start font-medium">{t.students.name}</th>
                        <th className="px-2 py-2 text-end font-medium">{t.yearEnd.yearly}</th>
                        <th className="px-2 py-2 text-start font-medium">{t.yearEnd.decision}</th>
                        <th className="px-2 py-2 text-start font-medium">{t.yearEnd.toClass}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...cls.pupils].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((p) => (
                        <tr key={p.id} className="border-b border-sand-100 last:border-0">
                          <td className="py-2 font-semibold tabular-nums">{p.rank ?? "—"}</td>
                          <td className="py-2"><Link href={`/${locale}/school/students/${p.id}`} className="font-medium hover:underline">{p.name}</Link></td>
                          <td className="px-2 py-2 text-end font-bold tabular-nums">{p.average?.toFixed(2) ?? "—"}</td>
                          <td className="px-2 py-2">{p.decision && <Badge tone={DECISION_TONE[p.decision]}>{t.yearEnd.decisions[p.decision]}</Badge>}</td>
                          <td className="px-2 py-2" dir="ltr">{p.next_class_name || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        ) : <DecisionsForm t={t} locale={locale} data={data} />}
      </Card>

      {closed && reenrol && (
        <Card>
          <h2 className="font-semibold">{t.yearEnd.reenrolTitle}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.yearEnd.reenrolHelp}</p>
          {!reenrol.to_year ? (
            <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
              {t.yearEnd.noNextYear} <Link href={`/${locale}/school/classes`} className="font-semibold underline">{t.tabs.classes}</Link>
            </p>
          ) : (
            <div className="flex flex-col gap-6">
              {reenrol.next_years.length > 1 && (
                <nav className="flex w-fit gap-1 rounded-xl bg-sand-100 p-1 text-sm">
                  {reenrol.next_years.map((y) => (
                    <Link key={y.id} href={`/${locale}/school/year-end?year=${year.id}&to=${y.id}`} aria-current={y.id === reenrol.to_year?.id ? "page" : undefined}
                      className={`rounded-lg px-3 py-1.5 ${y.id === reenrol.to_year?.id ? "bg-white font-semibold shadow-sm" : "text-ink-500"}`}>{y.name}</Link>
                  ))}
                </nav>
              )}
              <p className="text-sm">{t.yearEnd.toYear.replace("{year}", reenrol.to_year.name).replace("{date}", formatDate(reenrol.to_year.date_start, locale))}</p>
              {reenrol.lines.length === 0 ? <p className="text-sm text-ink-500">{t.yearEnd.nobodyStays}</p> : (
                <ReenrolForm t={t} locale={locale} yearId={year.id} toYearId={reenrol.to_year.id} lines={reenrol.lines}
                  money={Object.fromEntries(reenrol.lines.map((l) => [l.id, money(l.fee + l.insurance)]))}
                  insurance={Object.fromEntries(reenrol.lines.filter((l) => l.insurance).map((l) => [l.id, money(l.insurance)]))} />
              )}
              {reenrol.lines.some((l) => l.class_id) && (
                <div className="rounded-xl bg-sand-50 p-4">
                  <h3 className="font-semibold">{t.yearEnd.billTitle}</h3>
                  <p className="mb-3 text-sm text-ink-500">{t.yearEnd.billHelp}</p>
                  <ReenrolBillForm t={t} locale={locale} yearId={year.id} toYearId={reenrol.to_year.id} families={reenrol.families_to_bill ?? 0} total={money(reenrol.to_bill ?? 0)} />
                </div>
              )}
              {reenrol.manager && !reenrol.started && reenrol.lines.some((l) => l.class_id && !l.moved) && (
                <div className="rounded-xl bg-sand-50 p-4">
                  <h3 className="font-semibold">{t.yearEnd.startTitle}</h3>
                  <p className="mb-3 text-sm text-ink-500">{t.yearEnd.startHelp.replace("{date}", formatDate(reenrol.to_year.date_start, locale))}</p>
                  <StartYearForm t={t} locale={locale} yearId={year.id} toYearId={reenrol.to_year.id} />
                </div>
              )}
            </div>
          )}
          {reenrol.leavers.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 font-semibold">{t.yearEnd.leavers}</h3>
              <ul className="flex flex-wrap gap-2 text-sm">
                {reenrol.leavers.map((l) => (
                  <li key={l.id} className="flex items-center gap-2 rounded-xl bg-sand-50 px-3 py-1.5">
                    <Link href={`/${locale}/school/students/${l.id}`} className="font-medium hover:underline">{l.name}</Link>
                    <span className="text-ink-500" dir="ltr">{l.class_name}</span>
                    <Badge tone={DECISION_TONE[l.decision]}>{t.yearEnd.decisions[l.decision]}</Badge>
                    <a href={`/${locale}/school/certificate/${l.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.yearEnd.certificate}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
