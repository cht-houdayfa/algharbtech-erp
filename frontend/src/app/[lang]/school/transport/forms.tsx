"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Bus, BusRoute, RouteStop, StaffName, Trip } from "@/lib/school";
import { DIRECTIONS, weekdayName, type Direction } from "@/lib/school-query";
import { archiveRoute, assignTransport, saveBus, saveBusTimes, saveRoute, schoolRideSkip, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
type Pupil = { id: number; name: string; class_name: string };

/** Adds or edits a bus: name, plate, seats, driver and attendant. */
export function BusForm({ t, locale, bus, staff }: { t: T; locale: Locale; bus?: Bus; staff: StaffName[] | null }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveBus, {});
  const k = t.transport;
  const v = { name: bus?.name ?? "", plate: bus?.plate ?? "", seats: String(bus?.seats ?? 30), driver: bus?.driver ?? "",
    driver_phone: bus?.driver_phone ?? "", attendant: bus?.attendant ?? "", driver_id: String(bus?.driver_id || ""),
    attendant_id: String(bus?.attendant_id || ""), ...state.values };
  const pick = (name: "driver_id" | "attendant_id", label: string) => (
    <Field label={label}>
      <select key={v[name]} name={name} defaultValue={v[name]} className={inputClass}>
        <option value="">{k.nobody}</option>
        {staff?.map((e) => <option key={e.id} value={e.id}>{[e.name, e.job, e.phone].filter(Boolean).join(" · ")}</option>)}
      </select>
    </Field>
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      {bus && <input type="hidden" name="id" value={bus.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={k.busName}><input name="name" required maxLength={60} defaultValue={v.name} className={inputClass} /></Field>
        <Field label={k.plate}><input name="plate" dir="ltr" maxLength={20} defaultValue={v.plate} className={inputClass} /></Field>
        <Field label={k.seats}><input name="seats" type="number" min={1} max={120} dir="ltr" defaultValue={v.seats} className={inputClass} /></Field>
        {staff ? <>{pick("driver_id", k.driver)}{pick("attendant_id", k.attendant)}</> : (
          <>
          <Field label={k.driver}><input name="driver" maxLength={80} defaultValue={v.driver} className={inputClass} /></Field>
          <Field label={k.driverPhone}><input name="driver_phone" type="tel" dir="ltr" maxLength={30} defaultValue={v.driver_phone} className={inputClass} /></Field>
          <Field label={k.attendant}><input name="attendant" maxLength={80} defaultValue={v.attendant} className={inputClass} /></Field>
          </>
        )}
      </div>
      {staff && (
        <p className="text-sm text-ink-500">
          {k.staffHelp} <Link href={`/${locale}/payroll/employees/new`} className="text-brand-700 hover:underline">{k.newEmployee}</Link>
        </p>
      )}
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : bus ? t.setup.save : k.addBus}</Button>
    </form>
  );
}

type StopRow = { key: number; id: number; name: string; pickup: string; dropoff: string };
type TripRow = { direction: Direction; bus_id: string; start: string; end: string; weekdays: string };
type SpecialRow = { key: number; id: number; direction: Direction; weekdays: string; level_ids: number[]; bus_id: string; start: string; end: string };
type Level = { id: number; name: string };
const ALL_DAYS = ["0", "1", "2", "3", "4", "5", "6"] as const;
const SCHOOL_DAYS = "012345";
const toggleDay = (days: string, d: string) => ALL_DAYS.filter((x) => (x === d ? !days.includes(x) : days.includes(x))).join("");

/** The days a trip runs, as small toggles (Monday to Sunday). */
function DayPicker({ locale, value, onChange, label }: { locale: Locale; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <span role="group" aria-label={label} className="flex flex-wrap gap-1">
      {ALL_DAYS.map((d) => (
        <button key={d} type="button" aria-pressed={value.includes(d)} onClick={() => onChange(toggleDay(value, d))}
          className={`rounded-lg px-2 py-1 text-xs font-semibold ring-1 ${value.includes(d) ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink-500 ring-sand-200"}`}>
          {weekdayName(locale, d, "short")}
        </button>
      ))}
    </span>
  );
}

/** Adds or edits a route: its bus, its monthly fee, its stops in order with their times, and its two trips (each with
 * its own bus if needed, and its departure and arrival). */
export function RouteForm({ t, locale, buses, route, currency, levels }: { t: T; locale: Locale; buses: Bus[]; route?: BusRoute; currency: string; levels?: Level[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRoute, {});
  const k = t.transport;
  const v = { name: route?.name ?? "", bus_id: String(route?.bus_id ?? ""), fee: route?.fee ? String(route.fee) : "", ...state.values };
  const initial: RouteStop[] = state.values?.stops ? JSON.parse(state.values.stops) : route?.stops ?? [];
  const [stops, setStops] = useState<StopRow[]>(() => (initial.length ? initial : [{ id: 0, name: "", pickup: "", dropoff: "", riders: 0 }])
    .map((s, i) => ({ key: i, id: s.id, name: s.name, pickup: s.pickup, dropoff: s.dropoff })));
  const [next, setNext] = useState(1000);
  const sentTrips: { direction: Direction; bus_id: number; start: string; end: string; weekdays?: string }[] | null =
    state.values?.trips ? JSON.parse(state.values.trips) : null;
  const [trips, setTrips] = useState<TripRow[]>(() => DIRECTIONS.map((direction) => {
    const sent = sentTrips?.find((x) => x.direction === direction);
    if (sent) return { direction, bus_id: sent.bus_id ? String(sent.bus_id) : "", start: sent.start, end: sent.end, weekdays: sent.weekdays ?? SCHOOL_DAYS };
    const trip: Trip | undefined = route?.trips.find((x) => x.direction === direction);
    return { direction, bus_id: trip?.own_bus && trip.bus_id ? String(trip.bus_id) : "", start: trip?.start ?? "", end: trip?.end ?? "",
      weekdays: trip?.weekdays ?? SCHOOL_DAYS };
  }));
  const editTrip = (direction: Direction, field: "bus_id" | "start" | "end" | "weekdays", value: string) =>
    setTrips((rows) => rows.map((r) => (r.direction === direction ? { ...r, [field]: value } : r)));
  const sentSpecials: SpecialRow[] | null = state.values?.specials ? JSON.parse(state.values.specials) : null;
  const [specials, setSpecials] = useState<SpecialRow[]>(() => sentSpecials ?? (route?.specials ?? []).map((sp, i) => ({
    key: i, id: sp.id, direction: sp.direction, weekdays: sp.weekdays, level_ids: sp.level_ids,
    bus_id: sp.own_bus && sp.bus_id ? String(sp.bus_id) : "", start: sp.start, end: sp.end })));
  const editSpecial = (key: number, patch: Partial<SpecialRow>) =>
    setSpecials((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // Controlled: React resets uncontrolled fields after an action, which would lose the stops typed.
  const edit = (key: number, field: "name" | "pickup" | "dropoff", value: string) =>
    setStops((rows) => rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  const move = (i: number, d: number) => setStops((rows) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return rows;
    const copy = [...rows];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });
  return (
    <form action={action} className="@container flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      {route && <input type="hidden" name="id" value={route.id} />}
      <div className="grid gap-3 @lg:grid-cols-3">
        <Field label={k.routeName}><input name="name" required maxLength={60} defaultValue={v.name} className={inputClass} /></Field>
        <Field label={k.bus}>
          <select key={`b${v.bus_id}`} name="bus_id" defaultValue={v.bus_id} className={inputClass}>
            <option value="">—</option>
            {buses.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name} ({k.seatsN.replace("{n}", String(b.seats))})</option>)}
          </select>
        </Field>
        <Field label={`${k.routeFee} (${currency})`} help={k.routeFeeHelp}>
          <input name="fee" inputMode="decimal" dir="ltr" defaultValue={v.fee} className={inputClass} />
        </Field>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-ink-700">{k.stops}</p>
        <div className="flex flex-col gap-2">
          <div className="hidden grid-cols-[2rem_1fr_6rem_6rem_5rem] gap-2 text-xs text-ink-500 @lg:grid">
            <span /><span>{k.stop}</span><span>{k.pickup}</span><span>{k.dropoff}</span><span />
          </div>
          {stops.map((s, i) => (
            <div key={s.key} className="grid grid-cols-[2rem_1fr] gap-2 @lg:grid-cols-[2rem_1fr_6rem_6rem_5rem]">
              <span className="self-center text-center text-sm font-semibold text-ink-500">{i + 1}</span>
              <input type="hidden" name="stop_id" value={s.id} />
              <input name="stop_name" maxLength={80} value={s.name} onChange={(e) => edit(s.key, "name", e.target.value)} aria-label={k.stop} placeholder={k.stop} className={inputClass} />
              <input name="stop_pickup" dir="ltr" value={s.pickup} onChange={(e) => edit(s.key, "pickup", e.target.value)} aria-label={k.pickup} placeholder="07:15" className={`${inputClass} col-start-2 @lg:col-start-auto`} />
              <input name="stop_dropoff" dir="ltr" value={s.dropoff} onChange={(e) => edit(s.key, "dropoff", e.target.value)} aria-label={k.dropoff} placeholder="17:10" className={`${inputClass} col-start-2 @lg:col-start-auto`} />
              <span className="col-start-2 flex items-center gap-1 sm:col-start-auto">
                <button type="button" onClick={() => move(i, -1)} aria-label={k.up} className="rounded px-1.5 text-ink-500 hover:bg-sand-100">↑</button>
                <button type="button" onClick={() => move(i, 1)} aria-label={k.down} className="rounded px-1.5 text-ink-500 hover:bg-sand-100">↓</button>
                <button type="button" onClick={() => setStops((rows) => rows.filter((r) => r.key !== s.key))} aria-label={k.removeStop}
                  className="rounded px-1.5 text-danger-700 hover:bg-danger-100">×</button>
              </span>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => { setStops((rows) => [...rows, { key: next, id: 0, name: "", pickup: "", dropoff: "" }]); setNext(next + 1); }}
          className="mt-2 text-sm font-semibold text-brand-700 hover:underline">+ {k.addStop}</button>
      </div>
      <div>
        <p className="text-sm font-medium text-ink-700">{k.trips}</p>
        <p className="mb-2 text-xs text-ink-500">{k.tripsHelp}</p>
        <div className="flex flex-col gap-2">
          <div className="hidden grid-cols-[1fr_9rem_6rem_6rem] gap-2 text-xs text-ink-500 @lg:grid">
            <span /><span>{k.bus}</span><span>{k.departure}</span><span>{k.arrival}</span>
          </div>
          {trips.map((tr) => (
            <div key={tr.direction} className="grid grid-cols-2 gap-2 @lg:grid-cols-[1fr_9rem_6rem_6rem]">
              <span className="col-span-2 self-center text-sm font-medium @lg:col-span-1">{k.directions[tr.direction]}</span>
              <input type="hidden" name="trip_direction" value={tr.direction} />
              <select name="trip_bus" value={tr.bus_id} onChange={(e) => editTrip(tr.direction, "bus_id", e.target.value)} aria-label={k.bus} className={`${inputClass} col-span-2 @lg:col-span-1`}>
                <option value="">{k.routeBus}</option>
                {buses.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input name="trip_start" dir="ltr" value={tr.start} onChange={(e) => editTrip(tr.direction, "start", e.target.value)} aria-label={k.departure} placeholder={tr.direction === "to_school" ? "07:00" : "16:30"} className={inputClass} />
              <input name="trip_end" dir="ltr" value={tr.end} onChange={(e) => editTrip(tr.direction, "end", e.target.value)} aria-label={k.arrival} placeholder={tr.direction === "to_school" ? "07:45" : "17:30"} className={inputClass} />
              <input type="hidden" name="trip_days" value={tr.weekdays} />
              <span className="col-span-2 @lg:col-span-4">
                <DayPicker locale={locale} value={tr.weekdays} onChange={(v) => editTrip(tr.direction, "weekdays", v)} label={`${k.mainDays} · ${k.directions[tr.direction]}`} />
              </span>
            </div>
          ))}
        </div>
      </div>
      {levels && (
        <div>
          <p className="text-sm font-medium text-ink-700">{k.specials}</p>
          <p className="mb-2 text-xs text-ink-500">{k.specialsHelp}</p>
          <input type="hidden" name="specials" value={JSON.stringify(specials)} />
          <div className="flex flex-col gap-3">
            {specials.map((sp) => (
              <fieldset key={sp.key} className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-sand-200">
                <div className="grid grid-cols-2 gap-2 @lg:grid-cols-[1fr_9rem_6rem_6rem]">
                  <select value={sp.direction} onChange={(e) => editSpecial(sp.key, { direction: e.target.value as Direction })} aria-label={k.trips} className={`${inputClass} col-span-2 @lg:col-span-1`}>
                    {DIRECTIONS.map((w) => <option key={w} value={w}>{k.directions[w]}</option>)}
                  </select>
                  <select value={sp.bus_id} onChange={(e) => editSpecial(sp.key, { bus_id: e.target.value })} aria-label={k.bus} className={`${inputClass} col-span-2 @lg:col-span-1`}>
                    <option value="">{k.routeBus}</option>
                    {buses.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                  <input dir="ltr" value={sp.start} onChange={(e) => editSpecial(sp.key, { start: e.target.value })} aria-label={k.departure} placeholder="12:15" className={inputClass} />
                  <input dir="ltr" value={sp.end} onChange={(e) => editSpecial(sp.key, { end: e.target.value })} aria-label={k.arrival} placeholder="13:00" className={inputClass} />
                </div>
                <DayPicker locale={locale} value={sp.weekdays} onChange={(v) => editSpecial(sp.key, { weekdays: v })} label={k.days} />
                <span role="group" aria-label={k.levels} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="text-xs text-ink-500">{k.levels}:</span>
                  {levels.map((lv) => (
                    <label key={lv.id} className="flex items-center gap-1">
                      <input type="checkbox" checked={sp.level_ids.includes(lv.id)}
                        onChange={(e) => editSpecial(sp.key, { level_ids: e.target.checked ? [...sp.level_ids, lv.id] : sp.level_ids.filter((x) => x !== lv.id) })} />
                      <bdi>{lv.name}</bdi>
                    </label>
                  ))}
                  {sp.level_ids.length === 0 && <span className="text-xs text-ink-500">({k.allLevels})</span>}
                </span>
                <button type="button" onClick={() => setSpecials((rows) => rows.filter((r) => r.key !== sp.key))}
                  className="w-fit text-xs font-semibold text-danger-700 hover:underline">{k.removeSpecial}</button>
              </fieldset>
            ))}
          </div>
          <button type="button" onClick={() => { setSpecials((rows) => [...rows, { key: next, id: 0, direction: "home", weekdays: "2", level_ids: [], bus_id: "", start: "", end: "" }]); setNext(next + 1); }}
            className="mt-2 text-sm font-semibold text-brand-700 hover:underline">+ {k.addSpecial}</button>
        </div>
      )}
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : route ? t.setup.save : k.addRoute}</Button>
    </form>
  );
}

/** Puts a pupil on a route and stop for both trips, or the morning or afternoon one only. */
export function AssignForm({ t, locale, routes, pupils, student, route, back, compact }: {
  t: T; locale: Locale; routes: BusRoute[]; pupils?: Pupil[]; student?: number; route?: number; back: string; compact?: boolean;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(assignTransport, {});
  const k = t.transport;
  const [chosen, setChosen] = useState(String(state.values?.route ?? route ?? routes[0]?.id ?? ""));
  const stops = routes.find((r) => String(r.id) === chosen)?.stops ?? [];
  const [ways, setWays] = useState(state.values?.direction ?? "both");
  return (
    <form action={action} className={compact ? "flex flex-wrap items-end gap-2" : "flex flex-col gap-3"}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      {student ? <input type="hidden" name="student" value={student} /> : (
        <Field label={k.pupil}>
          <select key={`p${state.values?.student ?? ""}`} name="student" required defaultValue={state.values?.student ?? ""} className={inputClass}>
            <option value="" disabled>—</option>
            {(pupils ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.class_name}</option>)}
          </select>
        </Field>
      )}
      {route ? <input type="hidden" name="route" value={route} /> : (
        <label className="text-sm">
          {!compact && <span className="mb-1.5 block font-medium text-ink-700">{k.route}</span>}
          <select name="route" value={chosen} onChange={(e) => setChosen(e.target.value)} aria-label={k.route} className={inputClass}>
            {routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
      )}
      <label className="text-sm">
        {!compact && <span className="mb-1.5 block font-medium text-ink-700">{k.stop}</span>}
        <select key={`s${chosen}-${state.values?.stop ?? ""}`} name="stop" defaultValue={state.values?.stop ?? ""} aria-label={k.stop} className={inputClass}>
          <option value="">{k.noStop}</option>
          <option value="home">{k.homeStop}</option>
          {stops.map((s) => {
            const time = ways === "home" ? s.dropoff : s.pickup;
            return <option key={s.id} value={s.id}>{s.home ? "🏠 " : ""}{s.name}{time && ` · ${time}`}</option>;
          })}
        </select>
      </label>
      <label className="text-sm">
        {!compact && <span className="mb-1.5 block font-medium text-ink-700">{k.trips}</span>}
        <select name="direction" value={ways} onChange={(e) => setWays(e.target.value)} aria-label={k.trips} className={inputClass}>
          {(["both", ...DIRECTIONS] as const).map((w) => <option key={w} value={w}>{k.ways[w]}</option>)}
        </select>
      </label>
      <Button className="w-fit" disabled={pending || routes.length === 0}>{pending ? t.form.working : k.assign}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** Takes a pupil off the bus, or off one trip only (the other one stays). */
export function TakeOffBus({ t, locale, student, back, direction }: { t: T; locale: Locale; student: number; back: string; direction?: Direction }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(assignTransport, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <input type="hidden" name="back" value={back} />
      {direction && <input type="hidden" name="direction" value={direction} />}
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{direction ? t.transport.takeOffTrip : t.transport.takeOff}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function ArchiveRoute({ t, locale, route }: { t: T; locale: Locale; route: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(archiveRoute, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="route" value={route} />
      <button disabled={pending} className="text-sm font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.transport.archive}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export type TimesRow = { id: number; name: string; class_name: string; stop: string; return_stop: string; to_school: boolean; home: boolean;
  pickup_time: string; dropoff_time: string; pickup_stop_time: string; dropoff_stop_time: string };

/** Each pupil's own times on a route, all in one table: the time the bus picks them up in the morning and drops them
 * off in the afternoon. Left empty, the pupil keeps their stop's time (shown in grey). */
export function TimesForm({ t, locale, route, rows, morning, afternoon, back }: {
  t: T; locale: Locale; route: number; rows: TimesRow[]; back: string;
  morning?: { start: string; end: string }; afternoon?: { start: string; end: string } }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveBusTimes, {});
  const k = t.transport;
  const cell = (row: TimesRow, way: "pickup" | "dropoff") => {
    const rides = way === "pickup" ? row.to_school : row.home;
    if (!rides) return <span className="text-ink-300">—</span>;
    const name = `${way}_${row.id}`;
    const own = way === "pickup" ? row.pickup_time : row.dropoff_time;
    const stopTime = way === "pickup" ? row.pickup_stop_time : row.dropoff_stop_time;
    const window = way === "pickup" ? morning : afternoon;
    return (
      <input name={name} type="time" step={60} dir="ltr" aria-label={`${row.name} · ${way === "pickup" ? k.timePickup : k.timeDropoff}`}
        key={`${name}:${state.values?.[name] ?? own}`} defaultValue={state.values?.[name] ?? own} placeholder={stopTime}
        min={window?.start || undefined} max={window?.end || undefined}
        className={`${inputClass} w-28 ${own || state.values?.[name] ? "" : "text-ink-500"}`} />
    );
  };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="route" value={route} />
      <input type="hidden" name="back" value={back} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="border-b border-sand-200 text-xs text-ink-500">
              <th className="py-2 text-start font-medium">{k.pupil}</th>
              <th className="py-2 text-start font-medium">{k.stop}</th>
              <th className="py-2 text-start font-medium">{k.timePickup}{morning?.start && <span className="block font-normal" dir="ltr">{morning.start}–{morning.end}</span>}</th>
              <th className="py-2 text-start font-medium">{k.timeDropoff}{afternoon?.start && <span className="block font-normal" dir="ltr">{afternoon.start}–{afternoon.end}</span>}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sand-200">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="py-2 pe-3"><input type="hidden" name="pupil" value={row.id} />
                  <span className="font-medium"><bdi>{row.name}</bdi></span> <span className="text-xs text-ink-500"><bdi>{row.class_name}</bdi></span></td>
                <td className="py-2 pe-3 text-xs text-ink-500"><bdi>{row.stop || row.return_stop}</bdi>
                  {row.return_stop && row.stop && row.return_stop !== row.stop && <> / <bdi>{row.return_stop}</bdi></>}</td>
                <td className="py-2 pe-3">{cell(row, "pickup")}
                  {row.to_school && !row.pickup_time && row.pickup_stop_time && <span className="ms-2 text-xs text-ink-500">{k.stopTimeIs.replace("{time}", row.pickup_stop_time)}</span>}</td>
                <td className="py-2">{cell(row, "dropoff")}
                  {row.home && !row.dropoff_time && row.dropoff_stop_time && <span className="ms-2 text-xs text-ink-500">{k.stopTimeIs.replace("{time}", row.dropoff_stop_time)}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-500">{k.timesHelp}</p>
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.timesSave}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** The school notes that a pupil will not ride on a day, one way or both (the crew see it on their list). */
export function RideSkipForm({ t, locale, pupils, today, back }: { t: T; locale: Locale; pupils: Pupil[]; today: string; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(schoolRideSkip, {});
  const k = t.transport;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.pupil}</span>
        <select key={`p${state.values?.student ?? ""}`} name="student" required defaultValue={state.values?.student ?? ""} className={inputClass}>
          <option value="" disabled>—</option>
          {pupils.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.class_name}</option>)}
        </select></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.date}</span>
        <input name="date" type="date" required min={today} dir="ltr" defaultValue={state.values?.date ?? today} className={inputClass} /></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.trips}</span>
        <select key={`d${state.values?.direction ?? ""}`} name="direction" defaultValue={state.values?.direction ?? "both"} className={inputClass}>
          {(["both", ...DIRECTIONS] as const).map((w) => <option key={w} value={w}>{k.ways[w]}</option>)}
        </select></label>
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.notRidingSave}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** Cancels a "not riding" note: the pupil takes the bus after all. */
export function RideBack({ t, locale, student, date, direction, back }: { t: T; locale: Locale; student: number; date: string; direction: Direction; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(schoolRideSkip, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="cancel" value="1" />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">{t.transport.rideBack}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
