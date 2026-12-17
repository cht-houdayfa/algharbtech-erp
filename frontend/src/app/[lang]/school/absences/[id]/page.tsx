import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getAbsence } from "@/lib/school";
import { weekdayName } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { AbsenceCounts, AbsenceWhen } from "../common";
import { AbsenceForm, CoverForm, DeleteAbsence } from "../forms";

export default async function AbsencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/absences">
      <SchoolTabs dict={dict} locale={locale} active="absences" />
      <Link href={`/${locale}/school/absences`} className="text-sm text-ink-500 hover:underline">{dict.school.absences.back}</Link>
      <Suspense fallback={<div className="mt-4 h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Promise<{ id: string }>; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.absences;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getAbsence(locale, key, Number(id) || 0));
  if ("denied" in res) return res.denied;
  const { absence: a, lessons, states, reasons, teachers } = res.data;
  const days = [...new Set(lessons.map((l) => l.date))];
  return (
    <div className="mt-3 flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold"><bdi>{a.teacher_name}</bdi></h1>
        <p className="mt-1 text-sm text-ink-500"><AbsenceWhen a={a} locale={locale} /> · {k.reasons[a.reason]}{a.justified && ` · ${k.justifiedShort}`}{a.note && <> · <bdi>{a.note}</bdi></>}</p>
        <div className="mt-2"><AbsenceCounts a={a} dict={dict} /></div>
      </div>
      <DoneNote t={t} done={sp.done} />
      <div className="grid gap-6 xl:grid-cols-5">
        <div className="flex flex-col gap-3 xl:col-span-3">
          <h2 className="font-semibold">{k.lessonsTitle}</h2>
          <p className="text-sm text-ink-500">{k.lessonsHelp}</p>
          {days.length === 0 && <Card><p className="text-sm text-ink-500">{k.noLesson}</p></Card>}
          {days.map((day) => (
            <section key={day} className="rounded-xl bg-white p-4 ring-1 ring-sand-200">
              <h3 className="mb-2 text-sm font-semibold">{weekdayName(locale, (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7)} <span className="font-normal text-ink-500"><bdi>{formatDate(day, locale)}</bdi></span></h3>
              <ul className="flex flex-col divide-y divide-sand-100">
                {lessons.filter((l) => l.date === day).map((l) => (
                  <li key={`${l.slot_id}-${l.date}`} id={`l${l.slot_id}-${l.date}`} className="flex flex-col gap-2 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm"><bdi dir="ltr" className="tabular-nums text-ink-500">{l.start} – {l.end}</bdi> · <bdi className="font-semibold">{l.subject_name}</bdi> · <bdi>{l.class_name}</bdi>{l.room_name && <> · <bdi className="text-ink-500">{l.room_name}</bdi></>}</p>
                      {l.cover ? (
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${l.cover.state === "cancelled" ? "bg-danger-100 text-danger-700" : l.cover.state === "covered" ? "bg-success-100 text-success-700" : "bg-sand-100"}`}>
                          {l.cover.state === "covered" ? k.coveredBy.replace("{name}", l.cover.substitute_name) : k.states[l.cover.state]}
                        </span>
                      ) : <span className="rounded-full bg-warning-100 px-2 py-0.5 text-xs font-semibold text-warning-700">{k.undecided}</span>}
                    </div>
                    <CoverForm t={t} locale={locale} absence={a.id} slot={l.slot_id} date={l.date} current={l.cover} candidates={l.candidates} states={states} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <Card className="h-fit xl:col-span-2">
          <h2 className="mb-4 font-semibold">{k.editTitle}</h2>
          <AbsenceForm t={t} locale={locale} teachers={teachers} reasons={reasons}
            draft={{ id: String(a.id), teacher: String(a.teacher_id), date_from: a.date_from, date_to: a.date_to, partial: a.partial ? "1" : "",
              start: a.start, end: a.end, reason: a.reason, justified: a.justified ? "1" : "", note: a.note }} />
          <div className="mt-5 border-t border-sand-100 pt-4"><DeleteAbsence t={t} locale={locale} absence={a.id} /></div>
        </Card>
      </div>
    </div>
  );
}
