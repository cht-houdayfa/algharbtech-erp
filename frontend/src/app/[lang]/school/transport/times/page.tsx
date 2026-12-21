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
import { getTransportTimes, type TimesPupil, type TimesTrip } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { PrintButton } from "../../../pos/print-button";
import { guarded, NeedOdoo, str, type Search } from "../../common";

/** A day's bus times pupil by pupil: each pupil's time, when they got on and got off, late ones shown. */
export default async function TransportTimesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.transport;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/transport/times">
      <SchoolTabs dict={dict} locale={locale} active="transport" />
      <div className="print:hidden">
        <Link href={`/${locale}/school/transport/today`} className="text-sm text-brand-700 hover:underline">{k.todayTitle}</Link>
      </div>
      <h1 className="mt-2 text-2xl font-bold">{k.timesReport}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500 print:hidden">{k.timesReportIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.transport;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(sp.date)) ? str(sp.date) : "";
  const route = /^\d{1,9}$/.test(str(sp.route)) ? Number(str(sp.route)) : undefined;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTransportTimes(locale, key, date, route));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/transport/times`;
  const q = (day: string) => `${base}?date=${day}${d.route_id ? `&route=${d.route_id}` : ""}`;
  const late = d.trips.reduce((n, tr) => n + tr.late, 0);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3 text-sm print:hidden">
        <Link href={q(shift(d.date, -1))} className="text-brand-700 hover:underline">{k.dayBefore}</Link>
        <span className="font-semibold"><bdi>{formatDate(d.date, locale)}</bdi>{d.date === d.today && <> · {k.todayWord}</>}</span>
        <Link href={q(shift(d.date, 1))} className="text-brand-700 hover:underline">{k.dayAfter}</Link>
        {d.date !== d.today && <Link href={`${base}${d.route_id ? `?route=${d.route_id}` : ""}`} className="text-brand-700 hover:underline">{k.todayWord}</Link>}
        <form method="get" action={base} className="ms-auto flex items-center gap-2">
          <input type="hidden" name="date" value={d.date} />
          <select name="route" defaultValue={d.route_id ?? ""} aria-label={k.route} className={inputClass}>
            <option value="">{k.allRoutesOption}</option>
            {d.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button className="rounded-xl bg-white px-3 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{k.show}</button>
        </form>
        <PrintButton label={k.print} />
      </div>
      <p className="hidden text-sm font-semibold print:block"><bdi>{formatDate(d.date, locale)}</bdi></p>
      {late > 0 && (
        <Card className="bg-warning-100 ring-warning-100 print:hidden">
          <p className="text-sm font-semibold text-warning-700">{k.lateCount.replace("{n}", String(late)).replace("{m}", String(d.late_minutes))}</p>
        </Card>
      )}
      {d.trips.length === 0 ? <Card><p className="text-sm text-ink-500">{k.noTripToday}</p></Card>
        : d.trips.map((tr) => <TripTimes key={tr.id} tr={tr} k={k} locale={locale} />)}
    </div>
  );
}

function TripTimes({ tr, k, locale }: { tr: TimesTrip; k: Dictionary["school"]["transport"]; locale: Locale }) {
  const morning = tr.direction === "to_school";
  return (
    <Card className="break-inside-avoid">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold"><Link href={`/${locale}/school/transport/${tr.route_id}`} className="hover:underline"><bdi>{tr.route_name}</bdi></Link></h2>
        <span className="text-sm text-ink-500">{k.directions[tr.direction]}{tr.start && <> · <span dir="ltr">{tr.start}–{tr.end}</span></>} · <bdi>{tr.bus_name || k.noBus}</bdi></span>
        {!tr.is_main && <span className="rounded bg-warning-100 px-1.5 text-xs font-semibold text-warning-700">{k.special}</span>}
        <span className="ms-auto flex flex-wrap items-center gap-2 text-xs">
          <Badge tone={tr.run_state === "running" ? "success" : "neutral"}>{k.runStates[tr.run_state]}</Badge>
          {tr.started && <span>{k.leftAt} <span dir="ltr">{tr.started}</span></span>}
          {tr.ended && <span>{k.endedAt} <span dir="ltr">{tr.ended}</span></span>}
          {tr.late > 0 && <Badge tone="warning">{k.lateN.replace("{n}", String(tr.late))}</Badge>}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="border-b border-sand-200 text-xs text-ink-500">
              <th className="py-2 text-start font-medium">{k.pupil}</th>
              <th className="py-2 text-start font-medium">{k.stop}</th>
              <th className="py-2 text-start font-medium">{morning ? k.timePickup : k.timeDropoff}</th>
              <th className="py-2 text-start font-medium">{k.gotOn}</th>
              <th className="py-2 text-start font-medium">{k.gotOff}</th>
              <th className="py-2 text-start font-medium">{k.gap}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sand-200">
            {tr.pupils.map((p) => <PupilRow key={p.id} p={p} k={k} locale={locale} />)}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function PupilRow({ p, k, locale }: { p: TimesPupil; k: Dictionary["school"]["transport"]; locale: Locale }) {
  const none = p.state === "absent" || p.state === "skip";
  return (
    <tr className={p.late ? "bg-warning-100/60" : none ? "text-ink-500" : ""}>
      <td className="py-2 pe-3"><Link href={`/${locale}/school/students/${p.id}`} className="font-medium hover:underline"><bdi>{p.name}</bdi></Link>
        <span className="ms-2 text-xs text-ink-500"><bdi>{p.class_name}</bdi></span></td>
      <td className="py-2 pe-3 text-ink-700"><bdi>{p.stop}</bdi></td>
      <td className="py-2 pe-3"><span dir="ltr" className={p.own_time ? "font-semibold" : ""}>{p.time || "—"}</span>{p.own_time && <span className="ms-1 text-xs" title={k.ownTime}>⏱</span>}</td>
      {none ? (
        <td colSpan={3} className="py-2 text-xs font-semibold">{p.state === "absent" ? k.stateAbsent : k.stateSkip}</td>
      ) : (
        <>
          <td className="py-2 pe-3"><span dir="ltr">{p.boarded || "—"}</span></td>
          <td className="py-2 pe-3"><span dir="ltr">{p.dropped || (p.state === "boarded" ? k.onBoard : "—")}</span></td>
          <td className="py-2">
            {p.gap === null ? <span className="text-ink-300">—</span> : (
              <span className={`text-xs font-semibold ${p.late ? "text-warning-700" : p.gap < 0 ? "text-brand-700" : "text-success-700"}`}>
                {p.gap > 0 ? k.minutesLate.replace("{n}", String(p.gap)) : p.gap < 0 ? k.minutesEarly.replace("{n}", String(-p.gap)) : k.onTime}
              </span>
            )}
          </td>
        </>
      )}
    </tr>
  );
}
