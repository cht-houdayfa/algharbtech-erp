"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Bus, BusRoute, RouteStop, Trip } from "@/lib/school";
import { DIRECTIONS, type Direction } from "@/lib/school-query";
import { archiveRoute, assignTransport, saveBus, saveRoute, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
type Pupil = { id: number; name: string; class_name: string };

/** Adds or edits a bus: name, plate, seats, driver and attendant. */
export function BusForm({ t, locale, bus }: { t: T; locale: Locale; bus?: Bus }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveBus, {});
  const k = t.transport;
  const v = { name: bus?.name ?? "", plate: bus?.plate ?? "", seats: String(bus?.seats ?? 30), driver: bus?.driver ?? "",
    driver_phone: bus?.driver_phone ?? "", attendant: bus?.attendant ?? "", ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      {bus && <input type="hidden" name="id" value={bus.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={k.busName}><input name="name" required maxLength={60} defaultValue={v.name} className={inputClass} /></Field>
        <Field label={k.plate}><input name="plate" dir="ltr" maxLength={20} defaultValue={v.plate} className={inputClass} /></Field>
        <Field label={k.seats}><input name="seats" type="number" min={1} max={120} dir="ltr" defaultValue={v.seats} className={inputClass} /></Field>
        <Field label={k.driver}><input name="driver" maxLength={80} defaultValue={v.driver} className={inputClass} /></Field>
        <Field label={k.driverPhone}><input name="driver_phone" type="tel" dir="ltr" maxLength={30} defaultValue={v.driver_phone} className={inputClass} /></Field>
        <Field label={k.attendant}><input name="attendant" maxLength={80} defaultValue={v.attendant} className={inputClass} /></Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : bus ? t.setup.save : k.addBus}</Button>
    </form>
  );
}

type StopRow = { key: number; id: number; name: string; pickup: string; dropoff: string };
type TripRow = { direction: Direction; bus_id: string; start: string; end: string };

/** Adds or edits a route: its bus, its monthly fee, its stops in order with their times, and its two trips (each with
 * its own bus if needed, and its departure and arrival). */
export function RouteForm({ t, locale, buses, route, currency }: { t: T; locale: Locale; buses: Bus[]; route?: BusRoute; currency: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRoute, {});
  const k = t.transport;
  const v = { name: route?.name ?? "", bus_id: String(route?.bus_id ?? ""), fee: route?.fee ? String(route.fee) : "", ...state.values };
  const initial: RouteStop[] = state.values?.stops ? JSON.parse(state.values.stops) : route?.stops ?? [];
  const [stops, setStops] = useState<StopRow[]>(() => (initial.length ? initial : [{ id: 0, name: "", pickup: "", dropoff: "", riders: 0 }])
    .map((s, i) => ({ key: i, id: s.id, name: s.name, pickup: s.pickup, dropoff: s.dropoff })));
  const [next, setNext] = useState(1000);
  const sentTrips: { direction: Direction; bus_id: number; start: string; end: string }[] | null =
    state.values?.trips ? JSON.parse(state.values.trips) : null;
  const [trips, setTrips] = useState<TripRow[]>(() => DIRECTIONS.map((direction) => {
    const sent = sentTrips?.find((x) => x.direction === direction);
    if (sent) return { direction, bus_id: sent.bus_id ? String(sent.bus_id) : "", start: sent.start, end: sent.end };
    const trip: Trip | undefined = route?.trips.find((x) => x.direction === direction);
    return { direction, bus_id: trip?.own_bus && trip.bus_id ? String(trip.bus_id) : "", start: trip?.start ?? "", end: trip?.end ?? "" };
  }));
  const editTrip = (direction: Direction, field: "bus_id" | "start" | "end", value: string) =>
    setTrips((rows) => rows.map((r) => (r.direction === direction ? { ...r, [field]: value } : r)));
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
            </div>
          ))}
        </div>
      </div>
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
          {stops.map((s) => {
            const time = ways === "home" ? s.dropoff : s.pickup;
            return <option key={s.id} value={s.id}>{s.name}{time && ` · ${time}`}</option>;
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
