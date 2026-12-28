"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ClockInfo } from "@/lib/attendance";

type T = Dictionary["clock"];
type Reply = { ok: boolean; error?: string; message?: string; result?: { ok?: boolean; error?: string; distance?: number | null; time?: string; direction?: "in" | "out" } };

const PHONE_KEY = "algharb_phone_id";

/** A random mark kept on this phone: the employee's account only clocks from the first one used. */
function phoneId() {
  let id = localStorage.getItem(PHONE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(PHONE_KEY, id);
  }
  return id;
}

export function ClockApp({ info, locale, t }: { info: ClockInfo; locale: Locale; t: T }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ good: boolean; text: string } | null>(null);
  const errors = t.errors as Record<string, string>;

  async function send(body: Record<string, unknown>): Promise<Reply> {
    try {
      const res = await fetch("/api/clock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, lang: locale }) });
      const reply = (await res.json()) as Reply;
      if (reply.error === "session") router.push(`/${locale}/login`);
      return reply;
    } catch {
      return { ok: false, error: "unavailable" };
    }
  }

  const failed = (code?: string, message?: string) => setNotice({ good: false, text: message ?? errors[code ?? ""] ?? errors.unavailable });

  function punch() {
    setNotice(null);
    if (!navigator.geolocation) return failed("no_gps");
    setBusy(true);
    // The position is read once, at this press: nothing follows the phone afterwards.
    navigator.geolocation.getCurrentPosition(async (p) => {
      const reply = await send({ op: "punch", phone_id: phoneId(), lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy });
      setBusy(false);
      const done = reply.result;
      if (!reply.ok) return failed(reply.error, reply.message);
      if (!done?.ok) {
        const away = done?.error === "outside" && done.distance != null ? ` (${done.distance} ${t.metres})` : "";
        return setNotice({ good: false, text: (errors[done?.error ?? ""] ?? errors.unavailable) + away });
      }
      setNotice({ good: true, text: `${done.direction === "out" ? t.doneOut : t.doneIn} ${done.time}` });
      router.refresh();
    }, (e) => {
      setBusy(false);
      failed(e.code === e.PERMISSION_DENIED ? "denied" : "no_gps");
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }

  async function consent() {
    setBusy(true);
    const reply = await send({ op: "consent" });
    setBusy(false);
    if (!reply.ok) return failed(reply.error, reply.message);
    router.refresh();
  }

  async function request(form: HTMLFormElement) {
    setBusy(true);
    setNotice(null);
    const reply = await send({ op: "request", ...Object.fromEntries(new FormData(form)) });
    setBusy(false);
    if (!reply.ok) return failed(reply.error, reply.message);
    form.reset();
    setNotice({ good: true, text: t.requestSent });
    router.refresh();
  }

  if (!info.enabled) return <Card className="m-4"><p className="text-sm text-warning-700">{errors.subscription}</p></Card>;
  return (
    <div className="flex flex-col gap-4 p-4">
      {!info.consent ? (
        <Card>
          <h2 className="font-semibold">{t.consentTitle}</h2>
          <ul className="my-3 list-disc ps-5 text-sm text-ink-700">
            {t.consentPoints.map((point) => <li key={point}>{point.replace("{months}", String(info.months))}</li>)}
          </ul>
          <Button disabled={busy} onClick={consent}>{t.consent}</Button>
        </Card>
      ) : (
        <>
          {info.other_phone && <p role="alert" className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{errors.other_phone}</p>}
          <button type="button" disabled={busy} onClick={punch}
            className={`mx-auto grid size-52 place-items-center rounded-full text-2xl font-bold text-white shadow-lg disabled:opacity-60 ${info.next === "in" ? "bg-brand-600" : "bg-accent-500"}`}>
            {busy ? t.locating : info.next === "in" ? t.clockIn : t.clockOut}
          </button>
          <p className="text-center text-xs text-ink-500">{t.positionNote}</p>
        </>
      )}
      {notice && <p role="status" className={`rounded-xl px-4 py-3 text-center text-sm font-semibold ${notice.good ? "bg-success-100 text-success-700" : "bg-danger-100 text-danger-700"}`}>{notice.text}</p>}
      <Card>
        <h2 className="mb-2 font-semibold">{t.today}</h2>
        {info.punches.length === 0 ? <p className="text-sm text-ink-500">{t.nothingYet}</p> : (
          <ul className="flex flex-col gap-1 text-sm">
            {info.punches.map((p, i) => <li key={i} className="flex justify-between"><span>{p.direction === "out" ? t.clockOut : t.clockIn}</span><bdi dir="ltr" className="font-mono">{p.time}</bdi></li>)}
          </ul>
        )}
      </Card>
      <Card>
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">{t.missed}</summary>
          <form className="mt-3 flex flex-col gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); void request(e.currentTarget); }}>
            <label className="flex flex-col gap-1">{t.date}<input type="date" name="date" required className={inputClass} /></label>
            <label className="flex flex-col gap-1">{t.time}<input type="time" name="time" required className={inputClass} /></label>
            <label className="flex flex-col gap-1">{t.direction}<select name="direction" className={inputClass}><option value="in">{t.clockIn}</option><option value="out">{t.clockOut}</option></select></label>
            <label className="flex flex-col gap-1">{t.reason}<input name="reason" required maxLength={200} className={inputClass} /></label>
            <Button disabled={busy}>{t.send}</Button>
          </form>
        </details>
        {info.requests.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {info.requests.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2">
                <bdi dir="ltr">{r.at}</bdi>
                <Badge tone={r.state === "approved" ? "success" : r.state === "rejected" ? "danger" : "warning"}>{t.states[r.state]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
