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
import { getTransportToday, type RideChange, type TodayTrip } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { CancelChange, ChangeForm, DecideChange, DecideDoor } from "./forms";

export default async function TransportTodayPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.transport;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/transport/today">
      <SchoolTabs dict={dict} locale={locale} active="transport" />
      <Link href={`/${locale}/school/transport`} className="text-sm text-brand-700 hover:underline">{k.allRoutes}</Link>
      <h1 className="mt-2 text-2xl font-bold">{k.todayTitle}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.todayIntro}</p>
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
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTransportToday(locale, key, date));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const base = `/${locale}/school/transport/today`;
  const back = `${base}?date=${d.date}`;
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link href={`${base}?date=${shift(d.date, -1)}`} className="text-brand-700 hover:underline">{k.dayBefore}</Link>
        <span className="font-semibold"><bdi>{formatDate(d.date, locale)}</bdi>{d.date === d.today && <> · {k.todayWord}</>}</span>
        <Link href={`${base}?date=${shift(d.date, 1)}`} className="text-brand-700 hover:underline">{k.dayAfter}</Link>
        {d.date !== d.today && <Link href={base} className="text-brand-700 hover:underline">{k.todayWord}</Link>}
        <Link href={`/${locale}/school/transport/times?date=${d.date}`} className="ms-auto rounded-xl bg-white px-4 py-2 font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100">⏱ {k.timesReport}</Link>
        <Link href={`/${locale}/school/transport/live`} className=" rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-brand-700">📍 {dict.bus.liveTitle}</Link>
      </div>
      {d.day_off && <Card className="bg-warning-100 ring-warning-100"><p className="text-sm font-semibold text-warning-700">{k.dayClosed.replace("{name}", d.day_off)}</p></Card>}

      {d.requests.length > 0 && (
        <Card className="ring-warning-700">
          <h2 className="mb-1 font-semibold">{k.requestsTitle.replace("{n}", String(d.requests.length))}</h2>
          <p className="mb-3 text-xs text-ink-500">{k.requestsHelp}</p>
          <ul className="flex flex-col divide-y divide-sand-200">
            {d.requests.map((x) => (
              <li key={x.id} className="flex flex-col gap-2 py-3">
                <ChangeLine x={x} k={k} locale={locale} />
                <DecideChange t={t} locale={locale} change={x.id} back={back} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">{k.dayPlan}</h2>
        {d.trips.length === 0 ? <Card><p className="text-sm text-ink-500">{k.noTripToday}</p></Card> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {d.trips.map((tr) => <TripCard key={tr.id} tr={tr} k={k} locale={locale} />)}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-semibold">{k.changesTitle}</h2>
          {d.changes.length === 0 ? <p className="text-sm text-ink-500">{k.noSkips}</p> : (
            <ul className="divide-y divide-sand-200">
              {d.changes.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                  <ChangeLine x={x} k={k} locale={locale} />
                  <span className="ms-auto"><CancelChange t={t} locale={locale} change={x.id} back={back} /></span>
                </li>
              ))}
            </ul>
          )}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">{k.changeAdd}</summary>
            <div className="mt-3"><ChangeForm t={t} locale={locale} date={d.date} back={back} routes={d.routes} pupils={d.pupils} /></div>
          </details>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">{k.notRidingList}</h2>
          {d.skips.length === 0 ? <p className="text-sm text-ink-500">{k.noSkips}</p> : (
            <ul className="divide-y divide-sand-200 text-sm">
              {d.skips.map((x) => (
                <li key={x.id} className="flex flex-wrap gap-x-2 py-1.5">
                  <Link href={`/${locale}/school/students/${x.student_id}`} className="font-medium hover:underline"><bdi>{x.name}</bdi></Link>
                  <span className="text-ink-500">· <bdi>{x.class_name}</bdi> · {k.short[x.direction]} · {k.skipBy[x.source]}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {d.doors.length > 0 && (
        <Card>
          <h2 className="mb-1 font-semibold">{k.doorsTitle}</h2>
          <p className="mb-3 text-xs text-ink-500">{k.doorsHelp}</p>
          <ul className="divide-y divide-sand-200">
            {d.doors.map((x) => x.proposed && (
              <li key={x.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="font-medium">🏠 <bdi>{x.name}</bdi> <span className="text-ink-500">· <bdi>{x.route}</bdi></span></span>
                <a href={`https://www.openstreetmap.org/?mlat=${x.proposed.lat}&mlon=${x.proposed.lon}#map=18/${x.proposed.lat}/${x.proposed.lon}`}
                  target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">{k.doorOnMap}</a>
                {x.proposed.accuracy !== null && <span className="text-xs text-ink-500">±{Math.round(x.proposed.accuracy)} m</span>}
                {x.current && <span className="text-xs text-warning-700">{k.doorReplaces}</span>}
                <span className="ms-auto"><DecideDoor t={t} locale={locale} stop={x.id} back={back} /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function ChangeLine({ x, k, locale }: { x: RideChange; k: Dictionary["school"]["transport"]; locale: Locale }) {
  return (
    <span className="text-sm">
      <Link href={`/${locale}/school/students/${x.student_id}`} className="font-medium hover:underline"><bdi>{x.name}</bdi></Link>
      <span className="text-ink-500"> · <bdi>{x.class_name}</bdi> · <bdi>{formatDate(x.date, locale)}</bdi> · {k.short[x.direction]}</span>
      <span className="block">→ <bdi>{x.route}</bdi> · <bdi>{x.stop}</bdi>{x.time && <> · <span dir="ltr">{x.time}</span></>}
        {x.note && <span className="text-ink-500"> · « <bdi>{x.note}</bdi> »</span>}</span>
    </span>
  );
}

function TripCard({ tr, k, locale }: { tr: TodayTrip; k: Dictionary["school"]["transport"]; locale: Locale }) {
  const full = tr.seats > 0 && tr.riders > tr.seats;
  const state = tr.stalled ? k.runStates.stalled : k.runStates[tr.run_state];
  return (
    <Link href={`/${locale}/school/transport/${tr.route_id}`} className="flex flex-col gap-1 rounded-card bg-white p-4 ring-1 ring-sand-200 hover:ring-brand-500">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold"><bdi>{tr.route_name}</bdi></p>
        <span className={`rounded px-1.5 text-xs font-semibold ${tr.stalled ? "bg-danger-100 text-danger-700" : tr.run_state === "running" ? "bg-success-100 text-success-700" : "bg-sand-100 text-ink-700"}`}>{state}</span>
      </div>
      <p className="text-sm text-ink-500">{k.short[tr.direction]}{tr.start && <> · <span dir="ltr">{tr.start}</span></>} · <bdi>{tr.bus_name || k.noBus}</bdi>
        {!tr.is_main && <span className="ms-1 rounded bg-warning-100 px-1 text-xs text-warning-700">{k.special}</span>}</p>
      <p className={`text-sm ${full ? "font-semibold text-danger-700" : ""}`}>{k.ridersOf.replace("{n}", String(tr.riders)).replace("{s}", String(tr.seats))}</p>
      <p className="text-xs text-ink-500">
        {k.dayCounts.replace("{b}", String(tr.boarded)).replace("{a}", String(tr.absent)).replace("{s}", String(tr.not_riding)).replace("{m}", String(tr.moved_in))}
      </p>
      {tr.delay !== null && Math.abs(tr.delay) >= 3 && (
        <p className={`text-xs font-semibold ${tr.delay > 0 ? "text-warning-700" : "text-brand-700"}`}>
          {(tr.delay > 0 ? k.late : k.early).replace("{n}", String(Math.abs(tr.delay)))}
        </p>
      )}
    </Link>
  );
}
