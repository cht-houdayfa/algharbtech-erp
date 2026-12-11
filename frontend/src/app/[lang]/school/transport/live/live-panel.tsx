"use client";

import { useActionState, useEffect, useState } from "react";
import { BusMap } from "@/components/bus-map";
import { CopyLink } from "@/components/copy-link";
import { Badge, Button, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { BusRun, CrewDevice, LiveMap } from "@/lib/bus-types";
import type { Direction } from "@/lib/school-query";
import { liveMap, pairBusPhone, renewBusLink, revokeBusPhone, type PairState, type SchoolFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

type B = Dictionary["bus"];
const REFRESH_MS = 15_000;

export function ageText(b: B, seconds: number) {
  return seconds < 60 ? b.ageSeconds.replace("{n}", String(seconds)) : b.ageMinutes.replace("{n}", String(Math.round(seconds / 60)));
}

/** The office's map of today's trips, refreshed every 15 seconds. */
export function LivePanel({ initial, locale, t, directions }: { initial: LiveMap; locale: Locale; t: B; directions: Record<Direction, string> }) {
  const [data, setData] = useState(initial);
  useEffect(() => {
    const timer = setInterval(async () => {
      const next = await liveMap(locale);
      if (next) setData(next);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [locale]);
  const running = data.runs.filter((r) => r.state === "running");
  const onMap = running.filter((r) => r.position);
  const stalled = running.filter((r) => r.stalled);
  return (
    <div className="flex flex-col gap-6">
    {stalled.length > 0 && (
      <div role="alert" className="rounded-card bg-danger-100 p-4 text-sm text-danger-700">
        <p className="font-semibold">{t.stalledTitle}</p>
        <ul className="mt-1 flex flex-col gap-1">
          {stalled.map((r) => (
            <li key={r.id}>
              <bdi>{r.bus_name}</bdi> · <bdi>{r.route_name}</bdi> · {t.stalledSince.replace("{age}", r.position ? ageText(t, r.position.age) : t.noPosition)}
              {r.driver_phone && <> · <a href={`tel:${r.driver_phone}`} dir="ltr" className="font-semibold underline">{r.driver_phone}</a></>}
            </li>
          ))}
        </ul>
      </div>
    )}
    <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold">{t.onTheRoad.replace("{n}", String(running.length))}</h2>
          <span className="text-xs text-ink-500">{t.refreshes}</span>
        </div>
        <BusMap label={t.map} height={440}
          buses={onMap.map((r) => ({ id: r.id, lat: r.position!.lat, lon: r.position!.lon, label: r.bus_name, stale: r.position!.stale }))}
          trails={onMap.map((r) => r.trail ?? [])}
          stops={data.stops.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon, label: s.name }))} />
        {running.length === 0 && <p className="mt-3 text-sm text-ink-500">{t.noneRunning}</p>}
      </Card>
      <Card>
        <h2 className="mb-3 font-semibold">{t.today}</h2>
        {data.runs.length === 0 ? <p className="text-sm text-ink-500">{t.noRunsToday}</p> : (
          <ul className="flex flex-col divide-y divide-sand-200">
            {data.runs.map((r) => <RunRow key={r.id} r={r} t={t} directions={directions} />)}
          </ul>
        )}
      </Card>
    </div>
    </div>
  );
}

function RunRow({ r, t, directions }: { r: BusRun; t: B; directions: Record<Direction, string> }) {
  const pos = r.position;
  return (
    <li className="flex flex-col gap-1 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium"><bdi>{r.bus_name}</bdi> · <bdi>{r.route_name}</bdi></span>
        <Badge tone={r.state === "done" ? "neutral" : r.stalled ? "danger" : pos?.stale || !pos ? "warning" : "success"}>
          {r.state === "done" ? t.done : r.stalled ? t.stalled : !pos ? t.noPosition : pos.stale ? t.lost : t.running}
        </Badge>
      </div>
      <p className="text-ink-500">
        {directions[r.direction]}
        {r.device && <> · 📱 <bdi>{r.device}</bdi></>}
        {pos && r.state === "running" && <> · {t.lastSeen} {ageText(t, pos.age)}{pos.speed > 0 && <> · <span dir="ltr">{Math.round(pos.speed)} km/h</span></>}</>}
      </p>
      <p className="text-ink-700">
        {t.boardedOf.replace("{b}", String(r.boarded)).replace("{n}", String(r.riders))}
        {r.absent > 0 && <> · {t.absentN.replace("{n}", String(r.absent))}</>}
        {r.driver_phone && <> · <a href={`tel:${r.driver_phone}`} dir="ltr" className="font-semibold text-brand-700 hover:underline">{r.driver_phone}</a></>}
      </p>
    </li>
  );
}

export function RenewLink({ t, b, locale, bus }: { t: Dictionary["school"]; b: B; locale: Locale; bus: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(renewBusLink, {});
  return (
    <form action={action} onSubmit={(e) => { if (!window.confirm(b.renewConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="bus" value={bus} />
      <button disabled={pending} className="whitespace-nowrap text-sm font-semibold text-danger-700 hover:underline disabled:opacity-50">{b.renew}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

/** Shows a QR code the crew app scans to pair the phone with the bus (valid a few minutes, once). */
export function PairPhone({ t, b, locale, bus }: { t: Dictionary["school"]; b: B; locale: Locale; bus: number }) {
  const [state, action, pending] = useActionState<PairState, FormData>(pairBusPhone, {});
  return (
    <div>
      <form action={action}>
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="bus" value={bus} />
        <Button disabled={pending} variant="secondary" className="whitespace-nowrap">{state.svg ? b.pairAgain : b.pair}</Button>
        <ErrorNote t={t} error={state.error} />
      </form>
      {state.svg && state.url && (
        <div className="mt-3 flex flex-col items-start gap-3 sm:flex-row">
          {/* The SVG is made by the server from our own URL: no user input in it. */}
          <div className="w-48 shrink-0 rounded-card bg-white p-2 ring-1 ring-sand-200" aria-label={b.pairQr}
            dangerouslySetInnerHTML={{ __html: state.svg }} />
          <div className="text-sm">
            <ol className="list-decimal ps-5 text-ink-700">
              <li>{b.pairStep1}</li>
              <li>{b.pairStep2}</li>
              <li>{b.pairStep3}</li>
            </ol>
            <p className="mt-2 text-ink-500">{b.pairValid.replace("{n}", String(state.minutes ?? 15))}</p>
            <p className="mt-2 text-ink-500">{b.pairOrSend}</p>
            <div className="mt-1"><CopyLink url={state.url} label={b.copy} copied={b.copied} /></div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PhoneRow({ d, t, b, locale }: { d: CrewDevice; t: Dictionary["school"]; b: B; locale: Locale }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(revokeBusPhone, {});
  const seen = d.last_seen ? new Date(d.last_seen).toLocaleString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-MA" : "en-GB",
    { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca", numberingSystem: "latn" }) : "";
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span>📱 <bdi className="font-medium">{d.name}</bdi></span>
      {d.state === "revoked" ? <Badge tone="neutral">{b.phoneRevoked}</Badge> : <Badge tone="success">{b.phonePaired}</Badge>}
      {seen && <span className="text-ink-500">{b.phoneSeen} <bdi dir="ltr">{seen}</bdi></span>}
      {d.state === "paired" && (
        <form action={action} onSubmit={(e) => { if (!window.confirm(b.revokeConfirm)) e.preventDefault(); }}>
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="device" value={d.id} />
          <button disabled={pending} className="font-semibold text-danger-700 hover:underline disabled:opacity-50">{b.revoke}</button>
          <ErrorNote t={t} error={state.error} />
        </form>
      )}
    </li>
  );
}
