"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BusMap } from "@/components/bus-map";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { MAX_POINTS, type BusRun, type CrewInfo, type CrewMark, type CrewPupil, type CrewTrip } from "@/lib/bus-types";
import type { Direction } from "@/lib/school-query";

type T = Dictionary["bus"];
type Fix = { lat: number; lon: number; accuracy: number; speed: number | null; at: number };
type Gps = "off" | "waiting" | "ok" | "denied" | "unsupported" | "error";
type WakeLockLike = { release: () => Promise<void> };

const PING_MS = 15_000;

async function call<T = unknown>(body: Record<string, unknown>): Promise<{ ok: boolean; result?: T; message?: string; error?: string }> {
  try {
    const res = await fetch("/api/bus", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 401) return { ok: false, error: "session" };
    return (await res.json()) as { ok: boolean; result?: T; message?: string };
  } catch {
    return { ok: false, error: "offline" };
  }
}

const clock = (ms: number, locale: Locale) =>
  new Intl.DateTimeFormat(`${locale === "ar" ? "ar-MA" : locale}-u-nu-latn`, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(ms);
const hhmm = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(`${locale === "ar" ? "ar-MA" : locale}-u-nu-latn`, { hour: "2-digit", minute: "2-digit" }).format(Date.parse(iso));

/**
 * The crew's phone during the day: pick a trip, start it, and the page sends the bus's position every 15 seconds
 * while it stays open (the screen is kept on where the phone allows it), ticks pupils at each stop, and records a
 * stop's position the first time the bus stands there.
 */
export function CrewApp({ info, locale, t, directions }: {
  info: CrewInfo; locale: Locale; t: T; directions: Record<Direction, string>;
}) {
  const router = useRouter();
  const [trips, setTrips] = useState(info.trips);
  const running = trips.find((x) => x.run?.state === "running") ?? null;
  const [gps, setGps] = useState<Gps>("off");
  const [fix, setFix] = useState<Fix | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [awake, setAwake] = useState<boolean | null>(null);
  const latest = useRef<Fix | null>(null);
  const lastSent = useRef<number>(0);

  // Signed out (session over, or the school signed this phone out): sign in again; kept positions stay saved.
  const api = useCallback(async <R = unknown>(body: Record<string, unknown>) => {
    const reply = await call<R>(body);
    if (reply.error === "session") router.push(`/${locale}/login`);
    return reply;
  }, [locale, router]);

  const updateTrip = useCallback((tripId: number, change: (trip: CrewTrip) => CrewTrip) =>
    setTrips((list) => list.map((x) => (x.id === tripId ? change(x) : x))), []);

  // Positions that could not be sent (no signal): kept, then sent together when the phone is back online.
  const pending = useRef<Fix[]>([]);
  const send = useCallback(async (runId: number) => {
    const f = latest.current;
    const fresh = f && f.at > lastSent.current ? [f] : [];
    const batch = [...pending.current, ...fresh].slice(-MAX_POINTS);
    if (batch.length === 0) return;
    const reply = batch.length === 1
      ? await api<{ ok: boolean; state: string }>({ op: "ping", lang: locale, run_id: runId, lat: batch[0].lat, lon: batch[0].lon, accuracy: batch[0].accuracy, speed: batch[0].speed })
      : await api<{ ok: boolean; state: string }>({ op: "positions", lang: locale, run_id: runId,
        points: batch.map((x) => ({ seq: x.at, at: x.at / 1000, lat: x.lat, lon: x.lon, accuracy: x.accuracy, speed: x.speed })) });
    if (reply.ok) {
      pending.current = [];
      try {
        localStorage.removeItem(`crew-pending-${runId}`);
      } catch { /* nothing kept */ }
      lastSent.current = Math.max(...batch.map((x) => x.at));
      setSentAt(Date.now());
      setProblem("");
    } else {
      if (reply.error !== "refused") {
        pending.current = batch;
        try {
          localStorage.setItem(`crew-pending-${runId}`, JSON.stringify(batch));
        } catch { /* storage full or off: kept in memory only */ }
      }
      setProblem(reply.error === "offline" ? t.offline : reply.message ?? t.error);
    }
  }, [api, locale, t]);

  // While a trip runs: follow the phone's position and send it every 15 seconds.
  const runId = running?.run?.id ?? null;
  useEffect(() => {
    if (!runId) return;
    if (!("geolocation" in navigator)) {
      queueMicrotask(() => setGps("unsupported"));
      return;
    }
    queueMicrotask(() => setGps((g) => (g === "ok" ? g : "waiting")));
    try {  // positions kept before the page was reloaded (no signal, signed in again)
      const kept = JSON.parse(localStorage.getItem(`crew-pending-${runId}`) ?? "[]") as Fix[];
      if (Array.isArray(kept) && kept.length && pending.current.length === 0) pending.current = kept;
    } catch { /* nothing usable kept */ }
    const watch = navigator.geolocation.watchPosition((p) => {
      const f = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: Math.round(p.coords.accuracy), speed: p.coords.speed, at: p.timestamp || Date.now() };
      latest.current = f;
      setFix(f);
      setGps("ok");
      if (!lastSent.current) void send(runId);
    }, (err) => setGps(err.code === err.PERMISSION_DENIED ? "denied" : "error"), { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 });
    const timer = setInterval(() => void send(runId), PING_MS);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
    };
  }, [runId, send]);

  // Keep the screen on during a trip (the position stops when the phone locks or the page is left).
  useEffect(() => {
    if (!runId) return;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockLike> } };
    let lock: WakeLockLike | null = null;
    const take = async () => {
      if (!nav.wakeLock) {
        setAwake(false);
        return;
      }
      if (document.visibilityState !== "visible") return;
      try {
        lock = await nav.wakeLock.request("screen");
        setAwake(true);
      } catch {
        setAwake(false);
      }
    };
    void take();
    const again = () => void take();
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      void lock?.release().catch(() => undefined);
    };
  }, [runId]);

  async function start(trip: CrewTrip) {
    setBusy(true);
    const reply = await api<BusRun>({ op: "start", lang: locale, trip_id: trip.id });
    setBusy(false);
    if (!reply.ok || !reply.result) {
      setProblem(reply.message ?? t.error);
      return;
    }
    lastSent.current = 0;
    const run = reply.result;
    setTrips((list) => list.map((x) => (x.id === trip.id ? { ...x, run } : x.run?.state === "running" ? { ...x, run: { ...x.run, state: "done" } } : x)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function finish(trip: CrewTrip) {
    if (!trip.run || !window.confirm(t.confirmFinish)) return;
    setBusy(true);
    await send(trip.run.id);
    const reply = await api<BusRun>({ op: "finish", lang: locale, run_id: trip.run.id });
    setBusy(false);
    if (!reply.ok || !reply.result) {
      setProblem(reply.message ?? t.error);
      return;
    }
    updateTrip(trip.id, (x) => ({ ...x, run: reply.result! }));
    setGps("off");
    router.refresh();
  }

  async function mark(trip: CrewTrip, pupil: number, value: CrewMark) {
    if (!trip.run) return;
    const before = trip.pupils.find((p) => p.id === pupil);
    if (!before) return;
    const next = nextMark(before, value);
    const at = Date.now() / 1000;
    updateTrip(trip.id, (x) => ({ ...x, pupils: x.pupils.map((p) => (p.id === pupil ? markLocally(p, next, at) : p)) }));
    const reply = await api<{ boarded_at: string | null; dropped_at: string | null }>({ op: "mark", lang: locale, run_id: trip.run.id, student_id: pupil, mark: next, at });
    if (!reply.ok || !reply.result) {
      updateTrip(trip.id, (x) => ({ ...x, pupils: x.pupils.map((p) => (p.id === pupil ? before : p)) }));
      setProblem(reply.message ?? t.offline);
      return;
    }
    const { boarded_at, dropped_at } = reply.result;
    updateTrip(trip.id, (x) => ({ ...x, pupils: x.pupils.map((p) => (p.id === pupil ? { ...p, boarded_at, dropped_at } : p)) }));
  }

  async function dropAll(trip: CrewTrip) {
    if (!trip.run) return;
    const at = Date.now() / 1000;
    setBusy(true);
    const reply = await api<{ dropped: number[]; at: string }>({ op: "drop_all", lang: locale, run_id: trip.run.id, at });
    setBusy(false);
    if (!reply.ok || !reply.result) {
      setProblem(reply.message ?? t.offline);
      return;
    }
    const { dropped, at: when } = reply.result;
    updateTrip(trip.id, (x) => ({ ...x, pupils: x.pupils.map((p) => (dropped.includes(p.id) ? { ...p, mark: "dropped", dropped_at: when } : p)) }));
  }

  async function stopHere(trip: CrewTrip, stopId: number) {
    const f = latest.current;
    if (!trip.run || !f) {
      setProblem(t.gps.waiting);
      return;
    }
    const reply = await api<{ lat: number; lon: number }>({ op: "stop_here", lang: locale, run_id: trip.run.id, stop_id: stopId, lat: f.lat, lon: f.lon, accuracy: f.accuracy });
    if (!reply.ok || !reply.result) {
      setProblem(reply.message ?? t.error);
      return;
    }
    const { lat, lon } = reply.result;
    setTrips((list) => list.map((x) => ({ ...x, stops: x.stops.map((s) => (s.id === stopId ? { ...s, lat, lon } : s)) })));
  }

  if (trips.length === 0) return <p className="m-4 rounded-card bg-white p-6 text-sm text-ink-500 ring-1 ring-sand-200">{info.day_off ? t.dayOff.replace("{name}", info.day_off) : t.noTrips}</p>;

  return (
    <div className="flex flex-col gap-4 p-4">
      {problem && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{problem}</p>}
      {running?.run ? (
        <RunView trip={running} t={t} locale={locale} directions={directions} gps={gps} fix={fix} sentAt={sentAt} awake={awake} busy={busy}
          onMark={(p, v) => void mark(running, p, v)} onDropAll={() => void dropAll(running)} onStopHere={(s) => void stopHere(running, s)} onFinish={() => void finish(running)} />
      ) : (
        <p className="rounded-xl bg-white px-4 py-3 text-sm text-ink-700 ring-1 ring-sand-200">{t.pick}</p>
      )}
      <section aria-label={t.trips} className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold text-ink-500">{t.trips} · <bdi>{info.date}</bdi></h2>
        {trips.map((trip) => {
          const state = trip.run?.state;
          return (
            <div key={trip.id} className={`flex items-center justify-between gap-3 rounded-xl bg-white p-3 ring-1 ${state === "running" ? "ring-brand-500" : "ring-sand-200"}`}>
              <div>
                <p className="font-semibold">{directions[trip.direction]}</p>
                <p className="text-sm text-ink-500"><bdi>{trip.route_name}</bdi>{trip.start && <> · <span dir="ltr">{trip.start}–{trip.end}</span></>} · {t.pupilsN.replace("{n}", String(trip.pupils.length))}</p>
              </div>
              {state === "running" ? <span className="rounded-lg bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700">{t.running}</span>
                : (
                  <button type="button" disabled={busy} onClick={() => void start(trip)}
                    className={`shrink-0 rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 ${state === "done" ? "bg-sand-100 text-ink-700" : "bg-brand-600 text-white"}`}>
                    {state === "done" ? t.restart : t.start}
                  </button>
                )}
            </div>
          );
        })}
      </section>
      <p className="px-1 text-xs text-ink-500">{t.keepOpen}</p>
    </div>
  );
}

function RunView({ trip, t, locale, directions, gps, fix, sentAt, awake, busy, onMark, onDropAll, onStopHere, onFinish }: {
  trip: CrewTrip; t: T; locale: Locale; directions: Record<Direction, string>; gps: Gps; fix: Fix | null; sentAt: number | null;
  awake: boolean | null; busy: boolean; onMark: (pupil: number, mark: CrewMark) => void; onDropAll: () => void; onStopHere: (stop: number) => void; onFinish: () => void;
}) {
  const marks: CrewMark[] = ["boarded", "dropped", "absent"];
  const morning = trip.direction === "to_school";
  const label = (m: CrewMark) => (m === "dropped" && morning ? t.atSchool : t.marks[m]);
  const onBoard = trip.pupils.filter((p) => p.mark === "boarded").length;
  const droppedN = trip.pupils.filter((p) => p.mark === "dropped").length;
  const groups = [...trip.stops.map((s) => ({ ...s, key: String(s.id) })), { id: 0, name: t.noStop, time: "", lat: null, lon: null, key: "none" }]
    .map((s) => ({ ...s, pupils: trip.pupils.filter((p) => (p.stop_id ?? 0) === s.id) }))
    .filter((s) => s.id !== 0 || s.pupils.length > 0);
  const gpsText = gps === "ok" && fix ? t.gps.ok.replace("{m}", String(fix.accuracy)) : t.gps[gps === "off" ? "waiting" : gps];
  return (
    <section className="flex flex-col gap-3">
      <div className="rounded-card bg-white p-4 shadow-sm ring-2 ring-brand-500">
        <p className="text-xs font-semibold uppercase text-brand-700">{t.running}</p>
        <h2 className="text-lg font-bold">{directions[trip.direction]} · <bdi>{trip.route_name}</bdi></h2>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-ink-500">{t.position}</dt>
          <dd className={gps === "ok" ? "text-brand-700" : gps === "denied" || gps === "error" || gps === "unsupported" ? "text-danger-700" : "text-warning-700"}>
            {gpsText}{sentAt && <> · {t.sent} <span dir="ltr">{clock(sentAt, locale)}</span></>}
          </dd>
          <dt className="text-ink-500">{t.screen}</dt>
          <dd className={awake ? "text-brand-700" : "text-warning-700"}>{awake ? t.screenOn : t.screenOff}</dd>
          <dt className="text-ink-500">{t.onBoard}</dt>
          <dd className="font-semibold"><span dir="ltr">{onBoard} / {trip.pupils.length}</span>
            {droppedN > 0 && <span className="ms-2 font-normal text-ink-500">· {t.droppedN.replace("{n}", String(droppedN))}</span>}</dd>
        </dl>
        {morning && onBoard > 0 && (
          <button type="button" disabled={busy} onClick={() => { if (window.confirm(t.dropAllConfirm.replace("{n}", String(onBoard)))) onDropAll(); }}
            className="mt-3 w-full rounded-xl bg-brand-600 px-4 py-3 font-semibold text-white disabled:opacity-50">🏫 {t.dropAll.replace("{n}", String(onBoard))}</button>
        )}
        {fix && (
          <div className="mt-3">
            <BusMap label={t.map} height={200}
              buses={[{ id: 0, lat: fix.lat, lon: fix.lon, label: t.you }]}
              stops={trip.stops.filter((s) => s.lat !== null && s.lon !== null).map((s) => ({ id: s.id, lat: s.lat!, lon: s.lon!, label: s.name }))} />
          </div>
        )}
      </div>
      <ol className="flex flex-col gap-3">
        {groups.map((s, i) => (
          <li key={s.key} className="rounded-card bg-white p-3 ring-1 ring-sand-200">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="inline-flex flex-wrap items-baseline gap-x-2 font-semibold">{s.id !== 0 && <span className="text-ink-500">{i + 1}.</span>}<bdi>{s.name}</bdi>
                {s.time && <span className="text-sm font-normal text-ink-500" dir="ltr">{s.time}</span>}</h3>
              {s.id !== 0 && (
                <button type="button" onClick={() => onStopHere(s.id)} disabled={!fix}
                  className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-40">
                  {s.lat !== null ? t.stopAgain : t.stopHere}
                </button>
              )}
            </div>
            {s.pupils.length === 0 ? <p className="mt-1 text-sm text-ink-500">—</p> : (
              <ul className="mt-2 flex flex-col divide-y divide-sand-200">
                {s.pupils.map((p) => (
                  <li key={p.id} className={`flex flex-col gap-2 py-2 ${p.skip && !p.mark ? "opacity-60" : ""}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span><bdi className={`font-medium ${p.skip ? "line-through" : ""}`}>{p.name}</bdi> <span className="text-xs text-ink-500">· <bdi>{p.class_name}</bdi></span>
                        {p.time && p.time !== s.time && <span className="ms-1 text-xs text-ink-500">· {t.ownTime.replace("{time}", "")}<span dir="ltr">{p.time}</span></span>}
                        {(p.boarded_at || p.dropped_at) && <span className="mt-1 block text-xs text-brand-700">
                          {p.boarded_at && <>{t.gotOnAt} <span dir="ltr">{hhmm(p.boarded_at, locale)}</span></>}
                          {p.boarded_at && p.dropped_at && " · "}
                          {p.dropped_at && <>{t.gotOffAt} <span dir="ltr">{hhmm(p.dropped_at, locale)}</span></>}</span>}
                        {p.skip && <span className="mt-1 block w-fit rounded bg-warning-100 px-1.5 text-xs font-semibold text-warning-700">{t.notRidingBy[p.skip]}</span>}
                        {p.changed && <span className="mt-1 block w-fit rounded bg-brand-50 px-1.5 text-xs font-semibold text-brand-700">{t.changedToday}{p.note && <> · <bdi>{p.note}</bdi></>}</span>}
                        {p.health && p.health.length > 0 && <span className={`mt-1 block w-fit rounded px-1.5 text-xs font-semibold ${p.severe ? "bg-danger-100 text-danger-700" : "bg-warning-100 text-warning-700"}`}><span aria-hidden>⚕ </span>{p.health.join(" · ")}</span>}
                        {p.emergency_phone && p.emergency_phone !== p.guardian_phone && <a href={`tel:${p.emergency_phone}`} className="mt-1 block w-fit text-xs font-semibold text-danger-700 underline">{t.emergencyCall} <span dir="ltr">{p.emergency_phone}</span></a>}</span>
                      {p.guardian_phone && <a href={`tel:${p.guardian_phone}`} className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-brand-700 ring-1 ring-sand-200" aria-label={`${t.call} ${p.guardian_name}`}>📞 {t.call}</a>}
                    </div>
                    <div className="grid grid-flow-col gap-2">
                      {marks.map((m) => (
                        <button key={m} type="button" aria-pressed={p.mark === m} onClick={() => onMark(p.id, m)}
                          className={`rounded-xl px-2 py-3 text-sm font-semibold ring-1 ${p.mark === m
                            ? m === "absent" ? "bg-danger-100 text-danger-700 ring-danger-700" : "bg-brand-600 text-white ring-brand-600"
                            : "bg-white text-ink-700 ring-sand-200"}`}>
                          {label(m)}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      <button type="button" disabled={busy} onClick={onFinish} className="rounded-xl bg-ink-900 px-4 py-4 font-semibold text-white disabled:opacity-50">{t.finish}</button>
    </section>
  );
}

/** The mark a tap gives: the same button again takes it back (a drop-off taken back leaves the pupil on the bus). */
export function nextMark(p: CrewPupil, value: CrewMark): CrewMark | null {
  if (p.mark !== value) return value;
  return value === "dropped" && p.boarded_at ? "boarded" : null;
}

/** The pupil as the crew see it right after a tap, before the school's server answers (at: seconds since 1970). */
export function markLocally(p: CrewPupil, mark: CrewMark | null, at: number): CrewPupil {
  const iso = new Date(at * 1000).toISOString();
  if (!mark || mark === "absent") return { ...p, mark, boarded_at: null, dropped_at: null };
  if (mark === "boarded") return { ...p, mark, boarded_at: p.mark === "dropped" || p.mark === "boarded" ? p.boarded_at ?? iso : iso, dropped_at: null };
  return { ...p, mark, dropped_at: p.mark === "dropped" ? p.dropped_at ?? iso : iso };
}
