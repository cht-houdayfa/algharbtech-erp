import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getStaff, getTransport, type Trip } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../common";
import { AssignForm, BusForm, RouteForm } from "./forms";

export default async function TransportPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/transport">
      <SchoolTabs dict={dict} locale={locale} active="transport" />
      <h1 className="text-2xl font-bold">{t.transport.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.transport.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.transport;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getTransport(locale, key));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const staff = await getStaff(locale, key);
  const base = `/${locale}/school/transport`;
  const routes = d.routes.filter((r) => r.active);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-700">
        {k.summary.replace("{riders}", String(d.riders)).replace("{routes}", String(routes.length))}
        {" · "}{k.defaultFee} <bdi>{formatMoney(d.fee, d.currency, locale)}</bdi>
      </p>
        <span className="flex flex-wrap gap-2">
        <Link href={`${base}/today`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100">🗓 {k.todayTitle}</Link>
        <Link href={`${base}/live`} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">📍 {dict.bus.liveTitle}</Link>
        </span>
      </div>

      {d.waiting.length > 0 && (
        <Card className="bg-warning-100 ring-warning-100">
          <h2 className="font-semibold text-warning-700">{k.waiting.replace("{n}", String(d.waiting.length))}</h2>
          <p className="mb-3 mt-1 text-sm text-warning-700">{k.waitingHelp}</p>
          <ul className="flex flex-col gap-3">
            {d.waiting.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-3">
                <Link href={`/${locale}/school/students/${s.id}`} className="min-w-40 font-medium hover:underline">
                  <bdi>{s.name}</bdi> <span className="text-xs text-ink-500">· <bdi>{s.class_name}</bdi></span>
                </Link>
                {routes.length > 0
                  ? <AssignForm t={t} locale={locale} routes={routes} student={s.id} back="/school/transport" compact />
                  : <span className="text-sm text-ink-500">{k.noRoutes}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">{k.routes}</h2>
        {routes.length === 0 ? <Card><p className="text-sm text-ink-500">{k.noRoutes}</p></Card> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {routes.map((r) => {
              const full = r.trips.some((tr) => tr.seats > 0 && tr.riders >= tr.seats);
              return (
                <Link key={r.id} href={`${base}/${r.id}`} className="flex flex-col gap-2 rounded-card bg-white p-5 ring-1 ring-sand-200 hover:ring-brand-500">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold"><bdi>{r.name}</bdi></h3>
                    <Badge tone={full ? "danger" : "success"}>{k.ridersN.replace("{n}", String(r.riders))}</Badge>
                  </div>
                  <p className="text-sm text-ink-500">
                    {r.bus_name ? <bdi>{r.bus_name}</bdi> : k.noBus}
                    {r.driver && <> · <bdi>{r.driver}</bdi></>}
                  </p>
                  <ul className="flex flex-col gap-1 text-sm">
                    {r.trips.map((tr) => <li key={tr.id}><TripLine k={k} trip={tr} /></li>)}
                  </ul>
                  <ol className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-ink-700">
                    {r.stops.map((s, i) => (
                      <li key={s.id} className="inline-flex items-baseline gap-1 whitespace-nowrap">
                        {i > 0 && <span aria-hidden className="me-2 text-ink-300">›</span>}
                        <bdi>{s.name}</bdi>{s.pickup && <span className="ms-1 text-ink-500"><bdi dir="ltr">{s.pickup}</bdi></span>}
                      </li>
                    ))}
                  </ol>
                  <p className="mt-auto text-sm font-medium">
                    <bdi>{formatMoney(r.fee || d.fee, d.currency, locale)}</bdi> <span className="font-normal text-ink-500">{k.perMonth}</span>
                  </p>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{k.newRoute}</h2>
          <RouteForm t={t} locale={locale} buses={d.buses} currency={d.currency} />
        </Card>
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{k.buses}</h2>
          {d.buses.length === 0 ? <p className="mb-4 text-sm text-ink-500">{k.noBuses}</p> : (
            <ul className="mb-5 flex flex-col divide-y divide-sand-200">
              {d.buses.map((b) => (
                <li key={b.id} className="py-3">
                  <details>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium"><bdi>{b.name}</bdi></span>
                      {b.plate && <span className="rounded bg-sand-100 px-1.5 text-xs" dir="ltr">{b.plate}</span>}
                      <span className="text-sm text-ink-500">{k.seatsN.replace("{n}", String(b.seats))}</span>
                      {b.driver && <span className="text-sm text-ink-500"><bdi>{b.driver}</bdi>{b.driver_phone && <> · <a href={`tel:${b.driver_phone}`} dir="ltr" className="hover:underline">{b.driver_phone}</a></>}</span>}
                    </summary>
                    {b.trips.length > 0 && (
                      <div className="mt-2 ps-4">
                        <p className="mb-1 text-xs font-medium text-ink-500">{k.dayPlan}</p>
                        <ol className="flex flex-col gap-1 text-sm">
                          {b.trips.map((tr) => <li key={tr.id}><TripLine k={k} trip={tr} route /></li>)}
                        </ol>
                      </div>
                    )}
                    <div className="mt-3"><BusForm t={t} locale={locale} bus={b} staff={staff} /></div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mb-3 font-semibold">{k.addBus}</h3>
          <BusForm t={t} locale={locale} staff={staff} />
        </Card>
      </div>
    </div>
  );
}

/** One trip on one line: direction, times, and its bus with the seats taken (or the route, in a bus's day). */
function TripLine({ k, trip, route }: { k: Dictionary["school"]["transport"]; trip: Trip; route?: boolean }) {
  const full = trip.seats > 0 && trip.riders >= trip.seats;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span className={`rounded px-1.5 text-xs font-semibold ${trip.direction === "to_school" ? "bg-brand-50 text-brand-700" : "bg-sand-100 text-ink-700"}`}>{k.short[trip.direction]}</span>
      {trip.start ? <span dir="ltr" className="tabular-nums">{trip.start}–{trip.end}</span> : <span className="text-xs text-ink-500">{k.noTimes}</span>}
      <span className="text-ink-500">· <bdi>{route ? trip.route_name : trip.bus_name || k.noBus}</bdi></span>
      {trip.seats > 0 && <span className={`text-xs ${full ? "font-semibold text-danger-700" : "text-ink-500"}`}><bdi dir="ltr">{trip.riders} / {trip.seats}</bdi></span>}
    </span>
  );
}
