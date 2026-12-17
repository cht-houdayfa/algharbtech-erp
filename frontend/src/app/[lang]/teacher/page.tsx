import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { TeacherShell } from "@/components/teacher-shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getTeacherHome } from "@/lib/school";
import { formatHours, weekdayName } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { UpcomingCalendar } from "../school/calendar/common";
import { guarded, NeedOdoo } from "../school/common";

export default async function TeacherHomePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <TeacherShell locale={locale} dict={dict} active="today" path="">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Home dict={dict} locale={locale} />
      </Suspense>
    </TeacherShell>
  );
}

async function Home({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.teacher;
  if (!odooConfigured()) return <NeedOdoo t={dict.school} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTeacherHome(locale, key), "teacher");
  if ("denied" in res) return res.denied;
  const h = res.data;
  const base = `/${locale}/teacher`;
  const obsOn = h.features?.observations ?? true;
  const compOn = h.features?.competencies ?? true;
  const day = Number(h.weekday) < 6 ? weekdayName(locale, h.weekday) : "";
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">{t.hello.replace("{name}", h.teacher.name)}</h1>
        <p className="mt-1 text-sm text-ink-500">{day && `${day} · `}<bdi>{formatDate(h.date, locale)}</bdi>{h.year && <> · <bdi>{h.year.name}</bdi></>}</p>
      </div>
      {h.closed && <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{t.closed}</p>}
      {h.day_off && <p role="status" className="rounded-xl bg-success-100 px-4 py-3 text-sm font-semibold text-success-700">{dict.school.calendar.dayOff.replace("{name}", h.day_off)}</p>}
      <Card>
        <h2 className="mb-3 font-semibold">{t.today}</h2>
        {h.today.length === 0 ? <p className="text-sm text-ink-500">{t.noLessons}</p> : (
          <ul className="divide-y divide-sand-100">
            {h.today.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 py-3">
                <span dir="ltr" className="w-28 text-sm tabular-nums text-ink-500">{l.start} – {l.end}</span>
                <div className="min-w-40 flex-1">
                  <p className="font-semibold">{l.subject_name}</p>
                  <p className="text-xs text-ink-500"><bdi>{l.class_name}</bdi>{l.room_name && <> · <bdi>{l.room_name}</bdi></>}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`${base}/roll/${l.class_id}`}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${l.roll_taken ? "bg-success-100 text-success-700" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
                    {l.roll_taken ? t.rollTaken : t.takeRoll}
                  </Link>
                  {obsOn && <Link href={`${base}/observe/${l.class_id}?subject=${l.subject_id}`} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.observe.button}</Link>}
                  {compOn && <Link href={`${base}/skills/${l.class_id}?subject=${l.subject_id}`} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.skills.button}</Link>}
                  <Link href={`${base}/marks/${l.class_id}?subject=${l.subject_id}`} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.marks}</Link>
                  <Link href={`${base}/diary/${l.class_id}`} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.diary}</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {(h.upcoming?.length ?? 0) > 0 && <Card><UpcomingCalendar dict={dict} locale={locale} entries={h.upcoming!} /></Card>}
      {(h.covers?.length ?? 0) > 0 && (
        <Card className="ring-accent-500/40">
          <h2 className="mb-3 font-semibold">{t.coversTitle}</h2>
          <ul className="divide-y divide-sand-100">
            {h.covers!.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 py-3">
                <span className="w-40 text-sm text-ink-500">
                  {c.date === h.date ? t.coversToday : <bdi>{formatDate(c.date, locale)}</bdi>} · <bdi dir="ltr" className="tabular-nums">{c.start} – {c.end}</bdi>
                </span>
                <div className="min-w-40 flex-1">
                  <p className="font-semibold">{c.subject_name} · <bdi>{c.class_name}</bdi></p>
                  <p className="text-xs text-ink-500">{t.coversFor.replace("{name}", c.absent_name)}{c.room_name && <> · <bdi>{c.room_name}</bdi></>}{c.note && <> · <bdi>{c.note}</bdi></>}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">{t.classes}</h2>
          <span className="text-xs text-ink-500">{t.weekHours.replace("{h}", formatHours(h.hours))}</span>
        </div>
        {h.classes.length === 0 ? <Card><p className="text-sm text-ink-500">{t.noClasses}</p></Card> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {h.classes.map((c) => (
              <Card key={c.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold"><bdi>{c.name}</bdi></h3>
                  <span className="text-xs text-ink-500">{c.level_name} · {t.pupils.replace("{n}", String(c.pupils))}</span>
                  {c.main && <Badge tone="brand">{t.mainTeacher}</Badge>}
                </div>
                <ul className="mt-3 flex flex-col gap-1.5 text-sm">
                  {c.subjects.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-2">
                      <span>{s.name}{s.hours > 0 && <span className="text-xs text-ink-500"> · {formatHours(s.hours)}</span>}</span>
                      <span className="flex gap-3">
                        {obsOn && <Link href={`${base}/observe/${c.id}?subject=${s.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.observe.button}</Link>}
                        {compOn && <Link href={`${base}/skills/${c.id}?subject=${s.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.skills.button}</Link>}
                        <Link href={`${base}/marks/${c.id}?subject=${s.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.marks}</Link>
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-4">
                  <Link href={`${base}/roll/${c.id}`} className="text-xs font-semibold text-brand-700 hover:underline">
                    {c.roll_taken ? t.rollTaken : t.takeRoll}
                  </Link>
                  <Link href={`${base}/diary/${c.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.openDiary}</Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
