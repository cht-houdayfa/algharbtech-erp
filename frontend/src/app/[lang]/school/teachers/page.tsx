import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getTeachers } from "@/lib/school";
import { formatHours } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { payEnabled } from "@/lib/teacher-pay";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { RoomForm, TeacherForm } from "./forms";

export default async function TeachersPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/teachers">
      <SchoolTabs dict={dict} locale={locale} active="teachers" />
      <h1 className="text-2xl font-bold">{t.teachers.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.teachers.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const LOGIN_TONES = { none: "neutral", invited: "warning", active: "success" } as const;

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.teachers;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const all = str(sp.all) === "1";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTeachers(locale, key, all));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const pay = d.manager && await payEnabled(locale, key);
  const base = `/${locale}/school/teachers`;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      {pay && <Link href={`${base}/hours`} className="w-fit rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:ring-brand-300">{t.teacherPay.title}</Link>}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{k.list}{d.year && <span className="font-normal text-ink-500"> · <bdi>{d.year.name}</bdi></span>}</h2>
            <Link href={all ? base : `${base}?all=1`} className="text-xs font-semibold text-brand-700 hover:underline">{all ? k.hideInactive : k.showInactive}</Link>
          </div>
          {d.teachers.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 text-start font-medium">{k.name}</th>
                    <th className="py-2 text-start font-medium">{k.classes}</th>
                    <th className="py-2 text-end font-medium">{k.assigned}</th>
                    <th className="py-2 text-end font-medium">{k.scheduled}</th>
                    <th className="py-2 text-end font-medium">{k.login}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.teachers.map((x) => {
                    const over = x.weekly_hours > 0 && x.assigned > x.weekly_hours;
                    return (
                      <tr key={x.id} className="border-b border-sand-100 last:border-0">
                        <td className="py-2.5">
                          <Link href={`${base}/${x.id}`} className="font-medium text-brand-700 hover:underline">{x.name}</Link>
                          {!x.active && <span className="ms-2"><Badge>{k.inactive}</Badge></span>}
                          {x.specialty && <p className="text-xs text-ink-500">{x.specialty}</p>}
                        </td>
                        <td className="py-2.5 text-xs">{x.classes.length ? <bdi>{x.classes.join(", ")}</bdi> : "—"}</td>
                        <td className={`py-2.5 text-end tabular-nums ${over ? "font-semibold text-danger-700" : ""}`}>
                          {formatHours(x.assigned)}{x.weekly_hours > 0 && <span className="text-xs text-ink-500"> / {formatHours(x.weekly_hours)}</span>}
                        </td>
                        <td className={`py-2.5 text-end tabular-nums ${x.scheduled < x.assigned ? "text-warning-700" : ""}`}>{formatHours(x.scheduled)}</td>
                        <td className="py-2.5 text-end"><Badge tone={LOGIN_TONES[x.login.state]}>{k.loginStates[x.login.state]}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-ink-500">{k.hoursHelp}</p>
        </Card>
        <div className="flex flex-col gap-6">
          {d.manager && (
            <Card>
              <h2 className="mb-3 font-semibold">{k.new}</h2>
              <TeacherForm t={t} locale={locale} />
            </Card>
          )}
          <Card>
            <h2 className="mb-1 font-semibold">{k.rooms}</h2>
            <p className="mb-3 text-xs text-ink-500">{k.roomsHelp}</p>
            {d.rooms.length === 0 ? <p className="mb-3 text-sm text-ink-500">{k.noRooms}</p> : (
              <ul className="mb-4 divide-y divide-sand-100 text-sm">
                {d.rooms.map((r) => (
                  <li key={r.id} className="flex items-center justify-between py-2">
                    <Link href={`/${locale}/school/timetable?room=${r.id}`} className="text-brand-700 hover:underline">{r.name}</Link>
                    <span className="text-xs text-ink-500">{r.capacity ? k.seatsN.replace("{n}", String(r.capacity)) : ""}</span>
                  </li>
                ))}
              </ul>
            )}
            {d.manager && <RoomForm t={t} locale={locale} back={`/${locale}/school/teachers`} />}
          </Card>
        </div>
      </div>
    </div>
  );
}
