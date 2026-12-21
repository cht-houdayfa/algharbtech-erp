"use client";

import { useEffect, useRef, useState } from "react";
import { BusMap } from "@/components/bus-map";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ParentLive, ParentLiveTrip } from "@/lib/bus-types";
import type { Direction } from "@/lib/school-query";
import { parentBusLive } from "../actions";

type B = Dictionary["bus"];
const REFRESH_MS = 20_000;

const hhmm = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(`${locale === "ar" ? "ar-MA" : locale}-u-nu-latn`, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

function distanceText(b: B, m: number) {
  return m < 1000 ? b.metres.replace("{n}", String(Math.round(m / 10) * 10)) : b.km.replace("{n}", (m / 1000).toFixed(1));
}

/** Today's buses of the family's children: where the bus is, how far from the child's stop, and whether the child
 * boarded. Refreshed every 20 seconds; the browser can notify when the bus comes near (while the page is open). */
export function BusLive({ initial, locale, t, directions }: { initial: ParentLive; locale: Locale; t: B; directions: Record<Direction, string> }) {
  const [data, setData] = useState(initial);
  const [notify, setNotify] = useState<NotificationPermission | "unsupported">("default");
  const told = useRef(new Set<string>());
  useEffect(() => {
    queueMicrotask(() => setNotify("Notification" in window ? Notification.permission : "unsupported"));
    const timer = setInterval(async () => {
      const next = await parentBusLive(locale);
      if (next) setData(next);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [locale]);
  useEffect(() => {
    if (notify !== "granted") return;
    for (const x of data.trips) {
      const id = `${data.date}-${x.child_id}-${x.direction}`;
      if (x.state === "running" && (x.approach === "near" || x.approach === "at_stop") && !told.current.has(id)) {
        told.current.add(id);
        new Notification(t.nearTitle, { body: t.nearBody.replace("{child}", x.child_name).replace("{stop}", x.stop), tag: id });
      }
    }
  }, [data, notify, t]);
  const trips = data.trips.filter((x) => x.state !== "planned" || x.start);
  if (trips.length === 0) return null;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">📍 {t.parentTitle}</h2>
        {notify === "default" && (
          <button type="button" onClick={() => void Notification.requestPermission().then(setNotify)}
            className="rounded-xl bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100">🔔 {t.notifyMe}</button>
        )}
        {notify === "granted" && <span className="text-xs text-ink-500">🔔 {t.notifyOn}</span>}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {trips.map((x) => <TripCard key={`${x.child_id}-${x.direction}`} x={x} t={t} locale={locale} directions={directions} />)}
      </div>
      <p className="mt-3 text-xs text-ink-500">{t.parentFoot}</p>
    </Card>
  );
}

function TripCard({ x, t, locale, directions }: { x: ParentLiveTrip; t: B; locale: Locale; directions: Record<Direction, string> }) {
  const pos = x.position;
  const near = x.state === "running" && (x.approach === "near" || x.approach === "at_stop");
  // Absent: when it was noted. Otherwise when the child got on and got off, each with its own time.
  const markText = x.mark === "absent" && x.mark_at ? t.markAt.absent.replace("{time}", hhmm(x.mark_at, locale))
    : [x.boarded_at ? t.markAt.boarded.replace("{time}", hhmm(x.boarded_at, locale)) : null,
      x.dropped_at ? (x.direction === "to_school" ? t.arrivedAt : t.markAt.dropped).replace("{time}", hhmm(x.dropped_at, locale)) : null]
      .filter(Boolean).join(" · ") || (x.mark && x.mark_at ? t.markAt[x.mark].replace("{time}", hhmm(x.mark_at, locale)) : null);
  return (
    <div className={`rounded-xl p-3 ring-1 ${near ? "bg-warning-100 ring-warning-700" : "ring-sand-200"}`}>
      <p className="font-semibold"><bdi>{x.child_name}</bdi> · {directions[x.direction]}</p>
      <p className="text-sm text-ink-500"><bdi>{x.route}</bdi>{x.stop && <> · <bdi>{x.stop}</bdi></>}
        {x.time && <> · {x.direction === "to_school" ? t.pickupTime : t.dropoffTime} <span dir="ltr">{x.time}</span></>}</p>
      {x.changed && <p className="mt-2 rounded-lg bg-brand-50 px-2 py-1 text-sm text-brand-700">{t.changedToday}</p>}
      {x.skip && <p className="mt-2 rounded-lg bg-sand-100 px-2 py-1 text-sm font-semibold text-ink-700">{t.notRidingToday}</p>}
      <p className={`mt-2 text-sm font-semibold ${near ? "text-warning-700" : "text-ink-900"}`}>
        {x.state === "planned" ? t.planned.replace("{time}", x.start)
          : x.state === "done" ? (x.ended_at ? t.ended.replace("{time}", hhmm(x.ended_at, locale)) : t.done)
          : !pos ? t.startedNoPosition
          : pos.stale ? t.lostSignal
          : x.approach === "at_stop" ? t.atStop
          : x.distance !== null ? (near ? t.nearStop : t.onTheWay).replace("{d}", distanceText(t, x.distance))
          : t.running}
      </p>
      {x.state === "running" && x.eta != null && x.approach !== "at_stop" && pos && !pos.stale && (
        <p className="mt-1 text-sm font-semibold text-brand-700">⏱ {x.eta <= 1 ? t.etaNow : t.eta.replace("{n}", String(x.eta))}</p>
      )}
      {markText && <p className="mt-1 text-sm text-brand-700">✓ {markText}</p>}
      {x.state === "running" && pos && (
        <div className="mt-3">
          <BusMap label={t.map} height={220} buses={[{ id: 1, lat: pos.lat, lon: pos.lon, label: x.bus, stale: pos.stale }]}
            stops={x.stop_lat !== null && x.stop_lon !== null ? [{ id: 1, lat: x.stop_lat, lon: x.stop_lon, label: x.stop, highlight: true }] : []} />
        </div>
      )}
      {x.state === "running" && x.driver_phone && (
        <a href={`tel:${x.driver_phone}`} className="mt-2 inline-block text-sm font-semibold text-brand-700 hover:underline">📞 {t.callDriver} <span dir="ltr">{x.driver_phone}</span></a>
      )}
    </div>
  );
}
