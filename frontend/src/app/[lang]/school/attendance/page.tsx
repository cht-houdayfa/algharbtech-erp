import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getAbsenceDesk, getRoll, getSetup } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { RollForm } from "./roll-form";

export default async function AttendancePage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/attendance">
      <SchoolTabs dict={dict} locale={locale} active="attendance" />
      <h1 className="text-2xl font-bold">{t.attendance.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.attendance.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : today;
  const { key } = await requireSession(locale);
  const setupRes = await guarded(locale, t.noAccess, () => getSetup(locale, key));
  if ("denied" in setupRes) return setupRes.denied;
  const classes = setupRes.data.classes;
  if (classes.length === 0) return <Card><p className="text-sm text-ink-500">{t.classes.none}</p></Card>;
  const classId = classes.find((c) => String(c.id) === str(sp.class))?.id ?? classes[0].id;
  const [res, desk] = await Promise.all([
    guarded(locale, t.noAccess, () => getRoll(locale, key, classId, date)),
    getAbsenceDesk(locale, key).catch(() => null),
  ]);
  if ("denied" in res) return res.denied;
  const roll = res.data;
  const base = `/${locale}/school/attendance`;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      {desk && (
        <Link href={`${base}/alerts`} className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-4 py-3 text-sm ring-1 ${desk.reasons.length + desk.to_call.length > 0 ? "bg-warning-100 text-warning-700 ring-warning-100" : "bg-white text-ink-500 ring-sand-200"} hover:underline`}>
          <span className="font-semibold">{t.attendance.alerts.title}</span>
          <span>{t.attendance.alerts.summary.replace("{reasons}", String(desk.reasons.length)).replace("{calls}", String(desk.to_call.length))}</span>
        </Link>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <form action={base} className="mb-5 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-ink-500">{t.students.class}</span>
              <select name="class" defaultValue={classId} className={`${inputClass} w-48`}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.level_name}</option>)}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-ink-500">{t.attendance.date}</span>
              <input name="date" type="date" dir="ltr" max={today} defaultValue={date} className={`${inputClass} w-44`} />
            </label>
            <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.attendance.open}</button>
          </form>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="font-semibold"><bdi>{roll.class.name}</bdi> · <bdi>{formatDate(roll.date, locale)}</bdi></h2>
            {roll.taken ? <Badge tone="success">{t.attendance.taken.replace("{name}", roll.taken_by)}</Badge> : <Badge tone="warning">{t.attendance.notTaken}</Badge>}
          </div>
          {roll.pupils.length === 0 ? <p className="text-sm text-ink-500">{t.students.none}</p> : (
            <RollForm key={`${classId}-${date}-${roll.taken}`} t={t} locale={locale} classId={classId} className={roll.class.name} date={roll.date} pupils={roll.pupils} taken={roll.taken} />
          )}
        </Card>
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{t.attendance.recent}</h2>
          {roll.recent.length === 0 ? <p className="text-sm text-ink-500">{t.attendance.noRolls}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {roll.recent.map((r) => (
                <li key={r.date} className="flex items-center justify-between py-2">
                  <Link href={`${base}?class=${classId}&date=${r.date}`} className="text-brand-700 hover:underline"><bdi>{formatDate(r.date, locale)}</bdi></Link>
                  <span className="text-xs text-ink-500">{t.attendance.counts.replace("{absent}", String(r.absent)).replace("{late}", String(r.late))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
