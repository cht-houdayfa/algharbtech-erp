import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TeacherShell } from "@/components/teacher-shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getRoll } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { RollForm } from "../../../school/attendance/roll-form";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../../school/common";

type Params = Promise<{ id: string }>;

export default async function TeacherRollPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="class" path="">
      <Link href={`/${locale}/teacher`} className="text-sm text-brand-700 hover:underline">{dict.teacher.back}</Link>
      <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </TeacherShell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const raw = (await params).id;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const classId = Number(raw);
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : today;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, dict.teacher.notYours, () => getRoll(locale, key, classId, date), "teacher");
  if ("denied" in res) return <div className="mt-4">{res.denied}</div>;
  const roll = res.data;
  return (
    <div className="mt-3 flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t.attendance.title} · <bdi>{roll.class.name}</bdi></h1>
      <DoneNote t={t} done={sp.done} />
      <Card>
        <form action={`/${locale}/teacher/roll/${classId}`} className="mb-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-ink-500">{t.attendance.date}</span>
            <input name="date" type="date" dir="ltr" max={today} defaultValue={date} className={`${inputClass} w-44`} />
          </label>
          <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
        </form>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="font-semibold"><bdi>{formatDate(roll.date, locale)}</bdi></h2>
          {roll.taken ? <Badge tone="success">{t.attendance.taken.replace("{name}", roll.taken_by)}</Badge> : <Badge tone="warning">{t.attendance.notTaken}</Badge>}
        </div>
        {roll.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
          <RollForm key={`${classId}-${date}-${roll.taken}`} t={t} locale={locale} classId={classId} className={roll.class.name} date={roll.date} pupils={roll.pupils} taken={roll.taken} area="teacher" />
        )}
      </Card>
    </div>
  );
}
