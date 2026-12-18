"use client";

import { useActionState, useState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ParentDoor } from "@/lib/parent";
import type { RouteChoice } from "@/lib/school";
import { DIRECTIONS } from "@/lib/school-query";
import { ErrorNote } from "../../school/error-note";
import { parentDoorLocation, parentRideChange, parentRideChangeCancel, type ParentFormState } from "../actions";

type S = Dictionary["school"];

/** The family asks that their child takes another route or gets off at another stop on one day; the office answers. */
export function ParentRideChangeForm({ t, locale, student, today, routes }: { t: S; locale: Locale; student: number; today: string; routes: RouteChoice[] }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(parentRideChange, {});
  const k = t.transport;
  const v = state.values ?? {};
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.date}</span>
        <input name="date" type="date" required min={today} dir="ltr" defaultValue={v.date ?? today} className={inputClass} /></label>
      <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{k.trips}</span>
        <select key={`d${v.direction ?? ""}`} name="direction" defaultValue={v.direction ?? "home"} className={inputClass}>
          {(["both", ...DIRECTIONS] as const).map((w) => <option key={w} value={w}>{k.ways[w]}</option>)}
        </select></label>
      <label className="text-sm sm:col-span-2"><span className="mb-1 block text-xs text-ink-500">{k.changeTo}</span>
        <select key={`s${v.stop ?? ""}`} name="stop" required defaultValue={v.stop ?? ""} className={inputClass}>
          <option value="" disabled>{k.noStop}</option>
          {routes.filter((r) => r.stops.length > 0).map((r) => (
            <optgroup key={r.id} label={r.name}>
              {r.stops.map((s) => <option key={s.id} value={`${r.id}:${s.id}`}>{s.home ? k.homeStop : s.name}</option>)}
            </optgroup>
          ))}
        </select></label>
      <label className="text-sm sm:col-span-2"><span className="mb-1 block text-xs text-ink-500">{k.changeNote}</span>
        <input name="note" maxLength={200} defaultValue={v.note ?? ""} placeholder={k.changeNoteHint} className={inputClass} /></label>
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.changeAsk}</Button>
      <div className="sm:col-span-2"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function ParentRideChangeCancel({ t, locale, student, change }: { t: S; locale: Locale; student: number; change: number }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(parentRideChangeCancel, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="student" value={student} />
      <input type="hidden" name="change" value={change} />
      <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">{t.transport.changeCancel}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

type Fix = { lat: number; lon: number; accuracy: number };

/** Places the stop at the family's door from the phone, standing at the door, once the family agreed that the school
 * keeps that position for the bus only. The office checks it on a map before the bus uses it. */
export function ParentDoorForm({ t, locale, student, door }: { t: S; locale: Locale; student: number; door: ParentDoor }) {
  const [state, action, pending] = useActionState<ParentFormState, FormData>(parentDoorLocation, {});
  const [fix, setFix] = useState<Fix | null>(null);
  const [gps, setGps] = useState<"idle" | "busy" | "failed">("idle");
  const [consent, setConsent] = useState(false);
  const k = t.transport;
  const locate = () => {
    if (!("geolocation" in navigator)) { setGps("failed"); return; }
    setGps("busy");
    navigator.geolocation.getCurrentPosition(
      (p) => { setFix({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }); setGps("idle"); },
      () => setGps("failed"),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };
  return (
    <div className="rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
      <p className="font-semibold">🏠 {k.doorTitle} <span className="text-xs font-normal text-ink-500">· <bdi>{door.route}</bdi></span></p>
      <p className="mb-2 text-xs text-ink-500">
        {door.proposed ? k.doorWaiting : door.located ? k.doorKnown : k.doorHelp}
      </p>
      {door.proposed ? (
        <form action={action}>
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="student" value={student} />
          <input type="hidden" name="stop" value={door.stop_id} />
          <input type="hidden" name="clear" value="1" />
          <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">{k.doorTakeBack}</button>
        </form>
      ) : (
        <form action={action} className="flex flex-col gap-2">
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="student" value={student} />
          <input type="hidden" name="stop" value={door.stop_id} />
          <input type="hidden" name="lat" value={fix?.lat ?? ""} />
          <input type="hidden" name="lon" value={fix?.lon ?? ""} />
          <input type="hidden" name="accuracy" value={fix?.accuracy ?? ""} />
          <label className="flex items-start gap-2 text-xs text-ink-700">
            <input type="checkbox" name="consent" value="1" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            <span>{k.doorConsent}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={locate} disabled={!consent || gps === "busy"}
              className="rounded-xl bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">
              📍 {gps === "busy" ? k.doorLocating : door.located ? k.doorMove : k.doorLocate}
            </button>
            {fix && <span className="text-xs text-ink-500">{k.doorFix.replace("{m}", String(fix.accuracy))}</span>}
            {fix && <Button className="w-fit" disabled={pending || !consent}>{pending ? t.form.working : k.doorSend}</Button>}
          </div>
          {gps === "failed" && <p role="alert" className="text-xs text-danger-700">{k.doorNoGps}</p>}
        </form>
      )}
      <ErrorNote t={t} error={state.error} />
    </div>
  );
}
