import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getRoute } from "@/lib/school";
import { DIRECTIONS, type Direction } from "@/lib/school-query";
import type { Search } from "../../../common";
import { requireSession } from "@/lib/session";
import { PrintButton } from "../../../../pos/print-button";

type Params = Promise<{ id: string }>;

/** The driver's list of a route: pupils by stop with the times and parents' phones, on one A4 page; for one trip
 * (`?trip=to_school|home`, its pupils at their stop for that trip) or both. */
export default async function RouteListPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 px-4 py-8 print:bg-white print:p-0">
      <Suspense fallback={<div className="mx-auto h-96 max-w-3xl animate-pulse rounded-card bg-sand-100" />}>
        <Sheet dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Sheet({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.transport;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !odooConfigured()) notFound();
  const session = await requireSession(locale);
  let r;
  try {
    r = await getRoute(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
  const sp = await searchParams;
  const trip = (DIRECTIONS as string[]).includes(String(sp.trip)) ? (sp.trip as Direction) : null;
  const ways = trip ? [trip] : DIRECTIONS;
  const tripRow = trip ? r.trips.find((x) => x.direction === trip) : undefined;
  const bus = tripRow && tripRow.own_bus ? null : r.bus;
  const stopOf = (p: (typeof r.pupils)[number], w: Direction) => (w === "to_school" ? p.stop_id : p.return_stop_id) ?? null;
  const today = new Date().toISOString().slice(0, 10);
  // The pupil's time: their own when the school set one (in bold), else their stop's.
  const ownTime = (p: (typeof r.pupils)[number], w: Direction) => (w === "to_school" ? p.pickup_time : p.dropoff_time);
  const timeOf = (p: (typeof r.pupils)[number], w: Direction) => ownTime(p, w) || (w === "to_school" ? p.pickup_stop_time : p.dropoff_stop_time);
  // Each pupil once, at the stop of the first trip they take among those listed.
  const pupils = r.pupils.filter((p) => ways.some((w) => p[w]));
  const rows = [...r.stops.map((s) => ({ id: s.id as number | null, name: s.name, pickup: s.pickup, dropoff: s.dropoff })),
    { id: null, name: k.noStop, pickup: "", dropoff: "" }]
    .map((s) => ({ ...s, pupils: pupils.filter((p) => stopOf(p, ways.find((w) => p[w])!) === s.id) }))
    .filter((s) => s.pupils.length > 0 || s.id !== null);
  return (
    <>
      <div className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/${locale}/school/transport/${r.id}`} className="text-sm text-brand-700 hover:underline">{k.backToRoute}</Link>
        <PrintButton label={k.print} />
      </div>
      <article className="mx-auto w-full max-w-3xl bg-white p-4 text-sm sm:p-8 text-ink-900 shadow-sm ring-1 ring-sand-200 print:max-w-none print:p-0 print:shadow-none print:ring-0">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-2 border-b border-ink-900 pb-3">
          <div>
            <p className="text-xs text-ink-500"><bdi>{r.school}</bdi></p>
            <h1 className="text-xl font-bold">{k.listTitle} · <bdi>{r.name}</bdi></h1>
            {tripRow && <p className="mt-1 font-semibold">{k.directions[tripRow.direction]}
              {tripRow.start && <> · <span dir="ltr">{tripRow.start}–{tripRow.end}</span></>}</p>}
            <p className="mt-1 text-xs">
              {bus ? <><bdi>{bus.name}</bdi>{bus.plate && <> · <span dir="ltr">{bus.plate}</span></>}
                {bus.driver && <> · {k.driver}: <bdi>{bus.driver}</bdi></>}
                {bus.driver_phone && <> · <span dir="ltr">{bus.driver_phone}</span></>}
                {bus.attendant && <> · {k.attendant}: <bdi>{bus.attendant}</bdi></>}</>
                : tripRow?.bus_name ? <bdi>{tripRow.bus_name}</bdi> : k.noBus}
            </p>
          </div>
          <p className="text-xs"><bdi>{formatDate(today, locale)}</bdi> · {k.ridersN.replace("{n}", String(pupils.length))}</p>
        </header>
        <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-start">
          <thead>
            <tr className="border-b border-ink-300 text-xs text-ink-500">
              <th className="py-1.5 text-start font-medium">#</th>
              <th className="py-1.5 text-start font-medium">{k.pupil}</th>
              <th className="py-1.5 text-start font-medium">{t.students.class}</th>
              <th className="py-1.5 text-start font-medium">{k.parent}</th>
              <th className="py-1.5 text-start font-medium">{k.phone}</th>
              {ways.map((w) => <th key={w} className="w-20 py-1.5 text-center font-medium">{w === "to_school" ? k.morning : k.evening}</th>)}
            </tr>
          </thead>
          {rows.map((s, i) => (
            <tbody key={s.id ?? "none"} className="break-inside-avoid">
              <tr className="bg-sand-100 print:bg-sand-100">
                <td colSpan={5 + ways.length} className="px-2 py-1.5 font-semibold">
                  {s.id !== null && <>{i + 1}. </>}<bdi>{s.name}</bdi>
                  {s.pickup && ways.includes("to_school") && <span className="ms-3 text-xs font-normal">{k.pickup} <span dir="ltr">{s.pickup}</span></span>}
                  {s.dropoff && ways.includes("home") && <span className="ms-3 text-xs font-normal">{k.dropoff} <span dir="ltr">{s.dropoff}</span></span>}
                </td>
              </tr>
              {s.pupils.map((p, j) => (
                <tr key={p.id} className="border-b border-sand-200">
                  <td className="py-1.5 pe-2 text-ink-500">{j + 1}</td>
                  <td className="py-1.5 pe-2 font-medium"><bdi>{p.name}</bdi></td>
                  <td className="py-1.5 pe-2"><bdi>{p.class_name}</bdi></td>
                  <td className="py-1.5 pe-2"><bdi>{p.guardian_name}</bdi></td>
                  <td className="py-1.5 pe-2"><span dir="ltr">{p.guardian_phone}</span></td>
                  {ways.map((w) => (
                    <td key={w} className="py-1.5 text-center">
                      {p[w] ? (stopOf(p, w) === s.id || ways.length === 1 ? (
                        <span className="inline-flex items-center gap-1.5">
                          {timeOf(p, w) && <span dir="ltr" className={`text-xs ${ownTime(p, w) ? "font-bold" : ""}`}>{timeOf(p, w)}</span>}
                          <span className="inline-block size-4 border border-ink-500" /></span>)
                        : <span className="text-xs"><bdi>{r.stops.find((x) => x.id === stopOf(p, w))?.name ?? k.noStop}</bdi></span>)
                        : <span className="text-ink-300">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        </div>
        <p className="mt-6 text-xs text-ink-500">{k.listFoot}</p>
      </article>
    </>
  );
}
