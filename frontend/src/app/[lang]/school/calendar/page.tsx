import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolCalendar, type CalendarEntry } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { CalendarLine } from "./common";
import { CalendarForm, DeleteCalendarButton, LoadOfficialButton } from "./forms";

export default async function CalendarPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.calendar;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/calendar">
      <SchoolTabs dict={dict} locale={locale} active="calendar" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

/** Entries by month of their first day. */
function byMonth(entries: CalendarEntry[]) {
  const months = new Map<string, CalendarEntry[]>();
  for (const e of entries) {
    const m = e.date_from.slice(0, 7);
    months.set(m, [...(months.get(m) ?? []), e]);
  }
  return [...months.entries()];
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.calendar;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const yearId = Number(str(sp.year)) || undefined;
  const res = await guarded(locale, t.noAccess, () => getSchoolCalendar(locale, key, yearId));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/calendar`;
  const back = d.year ? `${base}?year=${d.year.id}` : base;
  const monthName = new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : locale, { month: "long", year: "numeric", numberingSystem: "latn" });
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      {d.years.length > 1 && (
        <nav className="flex flex-wrap gap-1 text-sm">
          {d.years.map((y) => (
            <Link key={y.id} href={`${base}?year=${y.id}`} aria-current={d.year?.id === y.id ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${d.year?.id === y.id ? "bg-white font-semibold shadow-sm ring-1 ring-sand-200" : "text-ink-500 hover:text-ink-900"}`}><bdi>{y.name}</bdi></Link>
          ))}
        </nav>
      )}
      {!d.year ? <Card><p className="text-sm text-ink-500">{k.noYear}</p></Card> : (
        <div className="grid gap-6 xl:grid-cols-5">
          <div className="flex flex-col gap-4 xl:col-span-3">
            <div className="grid grid-cols-2 gap-3">
              <Card><p className="text-2xl font-bold tabular-nums">{d.school_days}</p><p className="text-xs text-ink-500">{k.schoolDays}</p></Card>
              <Card><p className="text-2xl font-bold tabular-nums">{d.days_off}</p><p className="text-xs text-ink-500">{k.daysOff}</p></Card>
            </div>
            {d.entries.length === 0 ? <Card><p className="text-sm text-ink-500">{k.none}</p></Card> : byMonth(d.entries).map(([m, entries]) => (
              <Card key={m}>
                <h2 className="mb-1 font-semibold">{monthName.format(new Date(`${m}-01T12:00:00`))}</h2>
                <ul className="divide-y divide-sand-100">
                  {entries.map((e) => (
                    <li key={e.id} className={`py-2 ${e.date_to < d.today ? "opacity-60" : ""}`}>
                      <CalendarLine dict={dict} locale={locale} e={e} />
                      {d.staff && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs font-semibold text-brand-700">{k.edit}</summary>
                          <div className="mt-3 flex flex-col gap-3 rounded-xl bg-sand-100/60 p-3">
                            <CalendarForm t={t} locale={locale} back={back} kinds={d.kinds} levels={d.levels} entry={e} today={d.today} />
                            <DeleteCalendarButton t={t} locale={locale} back={back} entry={e.id} />
                          </div>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          {d.staff && (
            <div className="flex flex-col gap-6 xl:col-span-2">
              <Card className="h-fit">
                <h2 className="mb-1 font-semibold">{k.officialTitle}</h2>
                <p className="mb-4 text-sm text-ink-500">{d.has_official ? k.officialHelp : k.officialPartial}</p>
                <LoadOfficialButton t={t} locale={locale} year={d.year.id} />
              </Card>
              <Card className="h-fit">
                <h2 className="mb-1 font-semibold">{k.addTitle}</h2>
                <p className="mb-4 text-sm text-ink-500">{k.addHelp}</p>
                <CalendarForm t={t} locale={locale} back={back} kinds={d.kinds} levels={d.levels} today={d.today} />
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
