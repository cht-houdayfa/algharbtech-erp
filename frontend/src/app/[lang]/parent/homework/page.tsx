import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Card } from "@/components/ui";
import { formatDate } from "@/lib/format";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getParentDiary, getParentHome } from "@/lib/parent";
import { DiaryWeek, HomeworkList, WeekNav } from "../../school/diary/panel";
import { ExamList } from "../../school/exams/panel";
import { str, type Search } from "../../school/common";
import { UpcomingCalendar } from "../../school/calendar/common";
import { load, parentSession } from "../common";

export default async function ParentHomeworkPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="homework" path="/homework">
      <h1 className="text-2xl font-bold">{dict.parent.homeworkTitle}</h1>
      <p className="mb-5 mt-1 text-sm text-ink-500">{dict.parent.homeworkIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const sp = await searchParams;
  const { key } = await parentSession(locale);
  const home = await load(locale, t.noAccess, () => getParentHome(locale, key));
  if ("denied" in home) return home.denied;
  const children = home.data.children.filter((c) => c.state !== "left" && c.class_name);
  if (children.length === 0) return <Card><p className="text-sm text-ink-500">{t.noClass}</p></Card>;
  const child = children.find((c) => String(c.id) === str(sp.child)) ?? children[0];
  const week = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.week)) ? str(sp.week) : "";
  const res = await load(locale, t.noAccess, () => getParentDiary(locale, key, child.id, week));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/parent/homework`;
  const href = (c: number, w: string) => `${base}?${new URLSearchParams({ child: String(c), ...(w ? { week: w } : {}) })}`;
  return (
    <div className="flex flex-col gap-5">
      {children.length > 1 && (
        <nav className="flex flex-wrap gap-2">
          {children.map((c) => (
            <Link key={c.id} href={href(c.id, "")} aria-current={c.id === child.id ? "page" : undefined}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${c.id === child.id ? "bg-brand-600 text-white" : "bg-white ring-1 ring-sand-200 hover:bg-sand-100"}`}>
              {c.name} <span className="font-normal opacity-80">(<bdi>{c.class_name}</bdi>)</span>
            </Link>
          ))}
        </nav>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex h-fit flex-col gap-4 lg:order-last">
          {(d.changes?.length ?? 0) > 0 && (
            <Card className="ring-warning-500/40">
              <h2 className="mb-3 font-semibold">{dict.school.absences.changesTitle}</h2>
              <ul className="flex flex-col divide-y divide-sand-100 text-sm">
                {d.changes!.map((c, i) => (
                  <li key={i} className="py-2">
                    <p className="flex flex-wrap items-baseline justify-between gap-2">
                      <bdi className="font-semibold">{c.subject_name}</bdi>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.state === "cancelled" ? "bg-danger-100 text-danger-700" : "bg-sand-100"}`}>{dict.school.absences.familyStates[c.state]}</span>
                    </p>
                    <p className="text-xs text-ink-500"><bdi>{formatDate(c.date, locale)}</bdi> · <bdi dir="ltr">{c.start} – {c.end}</bdi></p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(d.calendar?.length ?? 0) > 0 && <Card><UpcomingCalendar dict={dict} locale={locale} entries={d.calendar!} /></Card>}
          <Card>
            <h2 className="mb-3 font-semibold">{dict.school.exams.upcomingTitle}</h2>
            <ExamList dict={dict} locale={locale} exams={d.exams ?? []} empty={dict.school.exams.noneUpcoming} />
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{dict.school.diary.homeworkTitle}</h2>
            <HomeworkList dict={dict} locale={locale} homework={d.homework} today={d.today} student={child.id} />
          </Card>
        </div>
        <div className="flex flex-col gap-4 lg:col-span-2">
          <WeekNav dict={dict} locale={locale} start={d.week_start} end={d.week_end} href={(w) => href(child.id, w)} />
          <DiaryWeek dict={dict} locale={locale} start={d.week_start} today={d.today} entries={d.entries} empty={dict.school.diary.noLesson} student={child.id} />
        </div>
      </div>
    </div>
  );
}
