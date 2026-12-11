"use client";

import { useActionState, useState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { saveRoll, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type Pupil = { id: number; name: string; status: "present" | "absent" | "late"; justified: boolean; reason: string };
const STATUSES = ["present", "absent", "late"] as const;
const TONES = { present: "bg-success-100 text-success-700 ring-success-700", absent: "bg-danger-100 text-danger-700 ring-danger-700", late: "bg-warning-100 text-warning-700 ring-warning-700" };

/** The roll of a class: everyone present by default, one tap to mark absent or late. */
export function RollForm({ t, locale, classId, date, pupils, taken, area }: { t: Dictionary["school"]; locale: Locale; classId: number; date: string; pupils: Pupil[]; taken: boolean; area?: "teacher" }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRoll, {});
  const [status, setStatus] = useState<Record<number, Pupil["status"]>>(Object.fromEntries(pupils.map((p) => [p.id, p.status])));
  const counts = STATUSES.map((s) => pupils.filter((p) => status[p.id] === s).length);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={classId} />
      <input type="hidden" name="date" value={date} />
      {area && <input type="hidden" name="area" value={area} />}
      <p className="text-sm text-ink-500">{STATUSES.map((s, i) => `${t.attendance.statuses[s]}: ${counts[i]}`).join(" · ")}</p>
      <ul className="divide-y divide-sand-100">
        {pupils.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <input type="hidden" name="pupil" value={p.id} />
            <input type="hidden" name={`status_${p.id}`} value={status[p.id]} />
            <span className="min-w-48 flex-1 text-sm font-medium">{p.name}</span>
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
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending || pupils.length === 0}>{pending ? t.form.working : taken ? t.attendance.update : t.attendance.save}</Button>
    </form>
  );
}
