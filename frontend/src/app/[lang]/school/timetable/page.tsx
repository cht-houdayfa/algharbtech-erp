import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import { WeekGrid } from "@/components/week-grid";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getTimetable } from "@/lib/school";
import { formatHours } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { LessonForm, RemoveLesson, SubjectTeacherForm } from "./forms";

export default async function TimetablePage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/timetable">
      <SchoolTabs dict={dict} locale={locale} active="timetable" />
      <h1 className="text-2xl font-bold">{t.timetable.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.timetable.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const num = (v: string | string[] | undefined) => Number(str(v)) || null;

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.timetable;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const pick = /^([ctr])(\d{1,9})$/.exec(str(sp.pick));
  const q = pick
    ? { yearId: num(sp.year), classId: pick[1] === "c" ? Number(pick[2]) : null, teacherId: pick[1] === "t" ? Number(pick[2]) : null, roomId: pick[1] === "r" ? Number(pick[2]) : null }
    : { yearId: num(sp.year), classId: num(sp.class), teacherId: num(sp.teacher), roomId: num(sp.room) };
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTimetable(locale, key, q));
  if ("denied" in res) return res.denied;
  const d = res.data;
  if (!d.year) return <Card><p className="text-sm text-ink-500">{t.overview.noYear}</p></Card>;
  const base = `/${locale}/school/timetable`;
  const yearQ = q.yearId ? `&year=${q.yearId}` : "";
  const self = d.view === "class" ? `${base}?class=${d.class_id}${yearQ}` : d.view === "teacher" ? `${base}?teacher=${d.teacher_id}${yearQ}` : `${base}?room=${d.room_id}${yearQ}`;
  const editable = d.manager && !d.closed;
  const selected = d.view === "class" ? `c${d.class_id}` : d.view === "teacher" ? `t${d.teacher_id}` : `r${d.room_id}`;
  const title = d.view === "class" ? d.class?.name : d.view === "teacher" ? d.teacher?.name : d.rooms.find((r) => r.id === d.room_id)?.name;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <Card>
        <form action={base} className="flex flex-wrap items-end gap-3">
          {d.years.length > 1 && (
            <label className="text-sm">
              <span className="mb-1 block text-ink-500">{t.timetable.year}</span>
              <select name="year" defaultValue={d.year.id} className={`${inputClass} w-36`}>
                {d.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
              </select>
            </label>
          )}
          <label className="text-sm">
            <span className="mb-1 block text-ink-500">{k.show}</span>
            {/* One select for the three views: the value's letter says which (class, teacher, room). */}
            <select name="pick" defaultValue={selected} className={`${inputClass} w-64`}>
              <optgroup label={k.byClass}>{d.classes.map((c) => <option key={c.id} value={`c${c.id}`}>{c.name} · {c.level_name}</option>)}</optgroup>
              {d.teachers.length > 0 && <optgroup label={k.byTeacher}>{d.teachers.map((x) => <option key={x.id} value={`t${x.id}`}>{x.name}</option>)}</optgroup>}
              {d.rooms.length > 0 && <optgroup label={k.byRoom}>{d.rooms.map((r) => <option key={r.id} value={`r${r.id}`}>{r.name}</option>)}</optgroup>}
            </select>
          </label>
          <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
        </form>
      </Card>
      {d.classes.length === 0 ? <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card> : (
        <>
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold"><bdi>{title}</bdi> · <bdi>{d.year.name}</bdi></h2>
              <span className="text-xs text-ink-500">{k.total.replace("{h}", formatHours(d.lessons.reduce((s, l) => s + l.hours, 0)))}</span>
            </div>
            <WeekGrid locale={locale} lessons={d.lessons} empty={k.free}
              show={d.view === "class" ? ["teacher", "room"] : d.view === "teacher" ? ["class", "room"] : ["class", "teacher"]}
              extra={editable ? (l) => <RemoveLesson t={t} locale={locale} lesson={l.id} back={self} /> : undefined} />
            {d.view === "teacher" && <Link href={`/${locale}/school/teachers/${d.teacher_id}`} className="mt-4 inline-block text-sm font-semibold text-brand-700 hover:underline">{k.teacherFile}</Link>}
          </Card>
          {d.view === "class" && d.class && d.subjects && (
            <div className="grid gap-6 xl:grid-cols-5">
              <Card className="xl:col-span-3">
                <h2 className="mb-1 font-semibold">{k.subjects}</h2>
                <p className="mb-3 text-xs text-ink-500">{k.subjectsHelp}</p>
                {d.subjects.length === 0 ? <p className="text-sm text-ink-500">{k.noSubjects}</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-ink-500">
                        <tr className="border-b border-sand-200">
                          <th className="py-2 text-start font-medium">{k.subject}</th>
                          <th className="py-2 text-start font-medium">{k.teacherHours}</th>
                          <th className="py-2 text-end font-medium">{t.teachers.scheduled}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.subjects.map((s) => (
                          <tr key={s.id} className="border-b border-sand-100 last:border-0">
                            <td className="py-2 font-medium">{s.name}</td>
                            <td className="py-2">
                              {editable && d.teachers.length > 0
                                ? <SubjectTeacherForm t={t} locale={locale} classId={d.class!.id} back={self} subject={s} teachers={d.teachers} />
                                : <span>{s.teacher_name || "—"}{s.hours > 0 && <span className="text-xs text-ink-500"> · {formatHours(s.hours)}</span>}</span>}
                            </td>
                            <td className={`py-2 text-end tabular-nums ${s.hours > 0 && s.scheduled !== s.hours ? "text-warning-700" : ""}`}>
                              {formatHours(s.scheduled)}{s.hours > 0 && <span className="text-xs text-ink-500"> / {formatHours(s.hours)}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {editable && d.teachers.length === 0 && (
                  <p className="mt-3 text-sm text-ink-500">{k.noTeachers} <Link href={`/${locale}/school/teachers`} className="font-semibold text-brand-700 hover:underline">{k.addTeachers}</Link></p>
                )}
              </Card>
              {editable && d.subjects.length > 0 && (
                <Card className="xl:col-span-2">
                  <h2 className="mb-1 font-semibold">{k.addTitle}</h2>
                  <p className="mb-3 text-xs text-ink-500">{k.addHelp}</p>
                  <LessonForm t={t} locale={locale} classId={d.class.id} back={self} subjects={d.subjects} teachers={d.teachers} rooms={d.rooms} />
                </Card>
              )}
            </div>
          )}
          {d.closed && <p className="text-sm text-ink-500">{k.closed}</p>}
        </>
      )}
    </div>
  );
}
