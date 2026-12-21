import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getRoute, getTransport } from "@/lib/school";
import { DIRECTIONS, weekdayName } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { ArchiveRoute, AssignForm, RideBack, RideSkipForm, RouteForm, TakeOffBus, TimesForm } from "../forms";

type Params = Promise<{ id: string }>;

export default async function RoutePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/transport">
      <SchoolTabs dict={dict} locale={locale} active="transport" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const id = Number((await params).id);
  const t = dict.school;
  const k = t.transport;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([getRoute(locale, key, id), getTransport(locale, key)]));
  if ("denied" in res) return res.denied;
  const [r, all] = res.data;
  const base = `/${locale}/school/transport`;
  const back = `/school/transport/${r.id}`;
  const here = `/${locale}/school/transport/${r.id}`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca" }).format(new Date());
  const days = (w: string) => w === "012345" ? k.everyDay : w.split("").map((d) => weekdayName(locale, d, "short")).join(" · ");
  const stopName = (sid: number | null | undefined) => r.stops.find((x) => x.id === sid)?.name ?? "";
  const mainTrip = (w: "to_school" | "home") => r.trips.find((x) => x.direction === w && x.start);
  const timeRows = r.pupils.map((p) => ({ id: p.id, name: p.name, class_name: p.class_name, to_school: p.to_school, home: p.home,
    stop: p.to_school ? stopName(p.stop_id) : "", return_stop: p.home ? stopName(p.return_stop_id) : "",
    pickup_time: p.pickup_time, dropoff_time: p.dropoff_time, pickup_stop_time: p.pickup_stop_time, dropoff_stop_time: p.dropoff_stop_time }));
  const full = r.trips.some((tr) => tr.seats > 0 && tr.riders >= tr.seats);
  // A pupil is listed at the stop of each trip they take on this route (once when it is the same stop both ways).
  const byStop = [...r.stops.map((s) => ({ id: s.id as number | null, name: s.name, pickup: s.pickup, dropoff: s.dropoff, home: s.home })),
    { id: null, name: k.noStop, pickup: "", dropoff: "" }]
    .map((s) => ({ ...s, pupils: r.pupils.flatMap((p) => {
      const ways = DIRECTIONS.filter((w) => p[w] && ((w === "to_school" ? p.stop_id : p.return_stop_id) ?? null) === s.id);
      return ways.length ? [{ ...p, ways }] : [];
    }) }))
    .filter((s) => s.id !== null || s.pupils.length > 0);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={base} className="text-sm text-brand-700 hover:underline">{k.allRoutes}</Link>
          <h1 className="mt-1 text-2xl font-bold"><bdi>{r.name}</bdi></h1>
          <p className="mt-1 text-sm text-ink-500">
            {r.bus ? <><bdi>{r.bus.name}</bdi>{r.bus.plate && <> · <span dir="ltr">{r.bus.plate}</span></>}
              {r.bus.driver && <> · {k.driver}: <bdi>{r.bus.driver}</bdi></>}
              {r.bus.driver_phone && <> · <a href={`tel:${r.bus.driver_phone}`} dir="ltr" className="hover:underline">{r.bus.driver_phone}</a></>}
              {r.bus.attendant && <> · {k.attendant}: <bdi>{r.bus.attendant}</bdi></>}</> : k.noBus}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={full ? "danger" : "success"}>{k.ridersN.replace("{n}", String(r.riders))}</Badge>
          <span className="text-sm font-medium text-ink-700">{k.printList}:</span>
          {DIRECTIONS.map((w) => (
            <Link key={w} href={`${base}/${r.id}/list?trip=${w}`} className="rounded-xl bg-white px-3 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{k.short[w]}</Link>
          ))}
          <Link href={`${base}/${r.id}/list`} className="rounded-xl bg-white px-3 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{k.listAll}</Link>
          <Link href={`${base}/times?route=${r.id}`} className="rounded-xl bg-brand-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">⏱ {k.timesReport}</Link>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {[...r.trips.map((tr) => ({ ...tr, times: [] as string[] })), ...r.specials].map((tr) => {
          const tripFull = tr.seats > 0 && tr.riders >= tr.seats;
          return (
            <Card key={tr.id}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{k.directions[tr.direction]}{!tr.is_main && <span className="ms-2 rounded bg-warning-100 px-1.5 text-xs font-semibold text-warning-700">{k.special}</span>}</h2>
                <Badge tone={tripFull ? "danger" : "success"}>{tr.seats ? k.ridersOf.replace("{n}", String(tr.riders)).replace("{s}", String(tr.seats)) : k.ridersN.replace("{n}", String(tr.riders))}</Badge>
              </div>
              <p className="mt-1 text-sm text-ink-500">
                {tr.start ? <><span dir="ltr" className="font-semibold text-ink-900">{tr.start}–{tr.end}</span> · </> : <>{k.noTimes} · </>}
                {tr.bus_name ? <bdi>{tr.bus_name}</bdi> : k.noBus}
              </p>
              <p className="mt-1 text-xs text-ink-500">{days(tr.weekdays)}{tr.levels.length > 0 && <> · <bdi>{tr.levels.join(", ")}</bdi></>}</p>
              {tr.times.some(Boolean) && (
                <p className="mt-1 text-xs text-ink-500">{r.stops.map((s, i) => tr.times[i] ? `${s.name} ${tr.times[i]}` : null).filter(Boolean).join(" · ")}</p>
              )}
            </Card>
          );
        })}
      </div>

      {r.pupils.length > 0 && (
        <Card>
          <details open={sp.done === "busTimes" || undefined}>
            <summary className="cursor-pointer">
              <span className="text-lg font-semibold">{k.timesTitle}</span>
              <span className="ms-3 text-sm text-ink-500">{k.timesIntro}</span>
            </summary>
            <div className="mt-4">
              <TimesForm t={t} locale={locale} route={r.id} rows={timeRows} back={here}
                morning={mainTrip("to_school")} afternoon={mainTrip("home")} />
            </div>
          </details>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{k.riders}</h2>
          {r.pupils.length === 0 ? <p className="text-sm text-ink-500">{k.noRiders}</p> : (
            <ol className="flex flex-col gap-5">
              {byStop.map((s, i) => (
                <li key={s.id ?? "none"}>
                  <h3 className="flex flex-wrap items-baseline gap-x-3 font-semibold">
                    {s.id !== null && <span className="text-ink-500">{i + 1}.</span>}
                    <bdi>{s.name}</bdi>
                    {"home" in s && s.home && <span className="rounded bg-sand-100 px-1.5 text-xs font-semibold text-ink-700">🏠 {k.homeStopTag}</span>}
                    {(s.pickup || s.dropoff) && <span className="text-xs font-normal text-ink-500">
                      {s.pickup && <>{k.pickup} <span dir="ltr">{s.pickup}</span></>}{s.pickup && s.dropoff && " · "}{s.dropoff && <>{k.dropoff} <span dir="ltr">{s.dropoff}</span></>}
                    </span>}
                  </h3>
                  {s.pupils.length === 0 ? <p className="mt-1 text-sm text-ink-500">—</p> : (
                    <ul className="mt-2 divide-y divide-sand-200 rounded-xl ring-1 ring-sand-200">
                      {s.pupils.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                          <Link href={`/${locale}/school/students/${p.id}`} className="min-w-40 font-medium hover:underline"><bdi>{p.name}</bdi></Link>
                          <span className="flex gap-1">
                            {p.ways.map((w) => <span key={w} className={`rounded px-1.5 text-xs font-semibold ${w === "to_school" ? "bg-brand-50 text-brand-700" : "bg-sand-100 text-ink-700"}`}>{k.short[w]}</span>)}
                          </span>
                          <span className="text-ink-500"><bdi>{p.class_name}</bdi></span>
                          {p.ways.map((w) => {
                            const own = w === "to_school" ? p.pickup_time : p.dropoff_time;
                            const time = own || (w === "to_school" ? p.pickup_stop_time : p.dropoff_stop_time);
                            return time ? (
                              <span key={w} className={`rounded px-1.5 text-xs ${own ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-500"}`} title={own ? k.ownTime : k.stopTime}>
                                {own && "⏱ "}{k.short[w]} <span dir="ltr">{time}</span></span>
                            ) : null;
                          })}
                          <span className="text-ink-500"><bdi>{p.guardian_name}</bdi>{p.guardian_phone && <> · <a href={`tel:${p.guardian_phone}`} dir="ltr" className="hover:underline">{p.guardian_phone}</a></>}</span>
                          <span className="ms-auto flex items-center gap-3">
                            <details className="text-xs">
                              <summary className="cursor-pointer font-semibold text-brand-700">{k.changeStop}</summary>
                              <div className="mt-2 flex flex-col gap-3">
                                <AssignForm t={t} locale={locale} routes={all.routes.filter((x) => x.active)} student={p.id} back={back} compact />
                              </div>
                            </details>
                            {p.ways.length === 2
                              ? <TakeOffBus t={t} locale={locale} student={p.id} back={back} />
                              : <TakeOffBus t={t} locale={locale} student={p.id} back={back} direction={p.ways[0]} />}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
          {r.active && r.candidates.length > 0 && (
            <div className="mt-6 border-t border-sand-200 pt-5">
              <h3 className="mb-3 font-semibold">{k.addRider}</h3>
              <AssignForm t={t} locale={locale} routes={[r]} route={r.id} pupils={r.candidates} back={back} />
            </div>
          )}
        </Card>
        <div className="flex flex-col gap-6">
          {r.pupils.length > 0 && (
            <Card>
              <h2 className="mb-1 text-lg font-semibold">{k.notRidingTitle}</h2>
              <p className="mb-3 text-sm text-ink-500">{k.notRidingHelp}</p>
              <RideSkipForm t={t} locale={locale} pupils={r.pupils} today={today} back={here} />
              <h3 className="mb-2 mt-4 text-sm font-semibold">{k.notRidingList}</h3>
              {r.skips.length === 0 ? <p className="text-sm text-ink-500">{k.noSkips}</p> : (
                <ul className="divide-y divide-sand-200 text-sm">
                  {r.skips.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <span className="font-medium"><bdi>{formatDate(x.date, locale)}</bdi></span>
                      <bdi>{x.name}</bdi>
                      <span className="text-ink-500">{k.short[x.direction]} · {k.skipBy[x.source]}</span>
                      <span className="ms-auto"><RideBack t={t} locale={locale} student={x.student_id} date={x.date} direction={x.direction} back={here} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <Card>
            <h2 className="mb-1 text-lg font-semibold">{k.editRoute}</h2>
            <p className="mb-4 text-sm text-ink-500">{k.monthly} <bdi>{formatMoney(r.fee || all.fee, all.currency, locale)}</bdi></p>
            <RouteForm key={JSON.stringify([r.stops, r.specials])} t={t} locale={locale} buses={all.buses} route={r} currency={all.currency} levels={r.levels} />
          </Card>
          {r.active && (
            <Card>
              <p className="mb-2 text-sm text-ink-500">{k.archiveHelp}</p>
              <ArchiveRoute t={t} locale={locale} route={r.id} />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
