import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { WeekGrid } from "@/components/week-grid";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getTeacher } from "@/lib/school";
import { formatHours } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { getTeacherPay } from "@/lib/teacher-pay";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { AssignmentForm, RemoveAssignment, TeacherAccess, TeacherForm } from "../forms";
import { PayForm } from "../pay-forms";

type Params = Promise<{ id: string }>;

export default async function TeacherPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/teachers">
      <SchoolTabs dict={dict} locale={locale} active="teachers" />
      <Link href={`/${locale}/school/teachers`} className="text-sm text-brand-700 hover:underline">{dict.school.teachers.back}</Link>
      <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const raw = (await params).id;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const id = Number(raw);
  const t = dict.school;
  const k = t.teachers;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const yearId = Number(str(sp.year)) || null;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTeacher(locale, key, id, yearId));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const x = d.teacher;
  const pay = d.manager ? await getTeacherPay(locale, key, id) : null;
  const self = `/${locale}/school/teachers/${id}${yearId ? `?year=${yearId}` : ""}`;
  const done = str(sp.done);
  return (
    <div className="mt-3 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{x.name}</h1>
          <p className="mt-1 text-sm text-ink-500">
            {[x.specialty, x.phone && <bdi key="p" dir="ltr">{x.phone}</bdi>, x.email && <bdi key="e" dir="ltr">{x.email}</bdi>].filter(Boolean).map((part, i) => <span key={i}>{i > 0 && " · "}{part}</span>)}
          </p>
        </div>
        {d.years.length > 1 && (
          <form action={`/${locale}/school/teachers/${id}`} className="flex items-center gap-2">
            <select name="year" defaultValue={d.year?.id} aria-label={t.timetable.year} className="rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-sand-200">
              {d.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
            </select>
            <button className="rounded-xl bg-white px-3 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
          </form>
        )}
      </div>
      {done === "teacherNew" ? <p role="status" className="rounded-xl bg-success-100 px-4 py-3 text-sm text-success-700">{k.created}</p> : <DoneNote t={t} done={sp.done} />}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-ink-500">{k.assigned}</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatHours(x.assigned)}</p>
          {x.weekly_hours > 0 && <p className={`mt-1 text-xs ${x.assigned > x.weekly_hours ? "font-semibold text-danger-700" : "text-ink-500"}`}>{k.ofContract.replace("{h}", formatHours(x.weekly_hours))}</p>}</Card>
        <Card><p className="text-xs text-ink-500">{k.scheduled}</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatHours(x.scheduled)}</p>
          {x.scheduled < x.assigned && <p className="mt-1 text-xs text-warning-700">{k.toSchedule.replace("{h}", formatHours(x.assigned - x.scheduled))}</p>}</Card>
        <Card><p className="text-xs text-ink-500">{k.classes}</p><p className="mt-1 text-2xl font-bold tabular-nums">{x.classes.length}</p></Card>
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{k.week}{d.year && <span className="font-normal text-ink-500"> · <bdi>{d.year.name}</bdi></span>}</h2>
          <Link href={`/${locale}/school/timetable?teacher=${id}${d.year ? `&year=${d.year.id}` : ""}`} className="text-xs font-semibold text-brand-700 hover:underline">{k.openTimetable}</Link>
        </div>
        <WeekGrid locale={locale} lessons={d.lessons} show={["class", "room"]} empty={k.free} />
      </Card>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-3 font-semibold">{k.assignments}</h2>
          {d.assignments.length === 0 ? <p className="mb-4 text-sm text-ink-500">{k.noAssignments}</p> : (
            <div className="overflow-x-auto">
              <table className="mb-5 w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 text-start font-medium">{t.students.class}</th>
                    <th className="py-2 text-start font-medium">{k.subject}</th>
                    <th className="py-2 text-end font-medium">{k.hoursWeek}</th>
                    <th className="py-2 text-end font-medium">{k.scheduled}</th>
                    {d.manager && <th className="py-2" />}
                  </tr>
                </thead>
                <tbody>
                  {d.assignments.map((a) => (
                    <tr key={a.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-2"><Link href={`/${locale}/school/timetable?class=${a.class_id}${d.year ? `&year=${d.year.id}` : ""}`} className="text-brand-700 hover:underline"><bdi>{a.class_name}</bdi></Link></td>
                      <td className="py-2">{a.subject_name}</td>
                      <td className="py-2 text-end tabular-nums">{formatHours(a.hours)}</td>
                      <td className={`py-2 text-end tabular-nums ${a.scheduled < a.hours ? "text-warning-700" : ""}`}>{formatHours(a.scheduled)}</td>
                      {d.manager && <td className="py-2 text-end"><RemoveAssignment t={t} locale={locale} assignment={a.id} back={self} /></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {d.manager && d.year?.state !== "closed" && d.classes.length > 0 && (
            <div className="rounded-xl bg-sand-50 p-4"><AssignmentForm t={t} locale={locale} teacher={id} back={self} classes={d.classes} /></div>
          )}
        </Card>
        <div className="flex flex-col gap-6">
          {d.manager && (
            <Card>
              <h2 className="mb-1 font-semibold">{k.access}</h2>
              <p className="mb-3 text-xs text-ink-500">{k.accessHelp}</p>
              <TeacherAccess t={t} s={dict.share} locale={locale} teacher={id} email={x.email} phone={x.phone} name={x.name} login={x.login} />
            </Card>
          )}
          {d.manager && (
            <Card>
              <h2 className="mb-3 font-semibold">{k.edit}</h2>
              <TeacherForm t={t} locale={locale} teacher={x} />
            </Card>
          )}
          {pay && (
            <Card>
              <h2 className="mb-1 font-semibold">{t.teacherPay.card}</h2>
              <p className="mb-3 text-xs text-ink-500">{t.teacherPay.cardHelp}</p>
              <PayForm t={t} locale={locale} teacher={id} pay={pay} />
              {pay.mode !== "monthly" && <Link href={`/${locale}/school/teachers/hours/${id}`} className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">{t.teacherPay.open}</Link>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
