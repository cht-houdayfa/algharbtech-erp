"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { deliverRoll, keepRoll, newRequestId, type RollItem, type RollLine } from "@/lib/roll-outbox";
import { sendRoll } from "../roll-actions";
import { ErrorNote } from "../error-note";
import { HealthAlerts } from "../health/form";

type Pupil = { id: number; name: string; status: "present" | "absent" | "late"; justified: boolean; reason: string; health?: string[]; severe?: boolean };
const STATUSES = ["present", "absent", "late"] as const;
const TONES = { present: "bg-success-100 text-success-700 ring-success-700", absent: "bg-danger-100 text-danger-700 ring-danger-700", late: "bg-warning-100 text-warning-700 ring-warning-700" };

/** The roll of a class: everyone present by default, one tap to mark absent or late. Saving keeps the roll on the
 * phone first and sends it; without signal it is sent by itself when the connection is back. */
export function RollForm({ t, locale, classId, className, date, pupils, taken, area }: {
  t: Dictionary["school"]; locale: Locale; classId: number; className: string; date: string; pupils: Pupil[]; taken: boolean; area?: "teacher";
}) {
  const router = useRouter();
  const offline = useOffline();
  const [status, setStatus] = useState<Record<number, Pupil["status"]>>(Object.fromEntries(pupils.map((p) => [p.id, p.status])));
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const [error, setError] = useState<string>();
  const counts = STATUSES.map((s) => pupils.filter((p) => status[p.id] === s).length);
  const o = t.attendance.offline;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const lines: RollLine[] = pupils.map((p) => ({
      student_id: p.id, status: status[p.id],
      justified: form.get(`justified_${p.id}`) === "1", reason: String(form.get(`reason_${p.id}`) ?? "").trim().slice(0, 128),
    }));
    const item: RollItem = { requestId: newRequestId(), lang: locale, classId, className, date, takenAt: Date.now(), lines };
    keepRoll(item);
    setError(undefined);
    setPhase("sending");
    const res = await deliverRoll(item, sendRoll);
    setPhase("idle");
    if (!res || (!res.ok && res.retry)) return; // kept on the phone: the banner says so and sends it later
    if (!res.ok) return setError(res.error);
    if (res.conflict) {
      setError("rollConflict");
      return router.refresh();
    }
    router.push(area === "teacher" ? `/${locale}/teacher/roll/${classId}?date=${date}&done=roll` : `/${locale}/school/attendance?class=${classId}&date=${date}&done=roll`);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm text-ink-500">{STATUSES.map((s, i) => `${t.attendance.statuses[s]}: ${counts[i]}`).join(" · ")}</p>
      <ul className="divide-y divide-sand-100">
        {pupils.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="flex min-w-48 flex-1 flex-col items-start gap-1 text-sm font-medium">{p.name}{p.health && <HealthAlerts alerts={p.health} severe={p.severe} />}</span>
            <span role="radiogroup" aria-label={p.name} className="flex gap-1">
              {STATUSES.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={status[p.id] === s} onClick={() => setStatus({ ...status, [p.id]: s })}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${status[p.id] === s ? `${TONES[s]} ring-1` : "bg-sand-100 text-ink-500 hover:text-ink-900"}`}>
                  {t.attendance.statuses[s]}
                </button>
              ))}
            </span>
            {status[p.id] !== "present" && (
              <>
                <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name={`justified_${p.id}`} value="1" defaultChecked={p.justified} className="size-4 accent-brand-600" />{t.attendance.justified}</label>
                <input name={`reason_${p.id}`} defaultValue={p.reason} placeholder={t.attendance.reason} aria-label={t.attendance.reason} maxLength={128} className={`${inputClass} w-52 py-1.5 text-xs`} />
              </>
            )}
          </li>
        ))}
      </ul>
      {error === "rollConflict"
        ? <p role="alert" className="rounded-xl bg-warning-100 px-3 py-2 text-sm text-warning-700">{o.conflict.replace("{name}", className)}</p>
        : <ErrorNote t={t} error={error} />}
      {phase === "sending" && offline && <p role="status" className="rounded-xl bg-warning-100 px-3 py-2 text-sm text-warning-700">{o.kept}</p>}
      <Button className="w-fit" disabled={phase === "sending" || pupils.length === 0}>
        {phase === "sending" ? (offline ? o.waiting : t.form.working) : taken ? t.attendance.update : t.attendance.save}
      </Button>
    </form>
  );
}
