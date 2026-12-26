"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Council, Distinction } from "@/lib/school";
import { closeCouncil, saveCouncil, type SchoolFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

type T = Dictionary["school"];
const DISTINCTIONS: Distinction[] = ["honour", "congrats", "encourage", "warning", "reprimand"];
const MENTION_TONE = { excellent: "success", very_good: "success", good: "brand", fair: "neutral", insufficient: "danger" } as const;

/** The council's sheet: when it met and who sat, then each pupil's decision and remark. */
export function CouncilForm({ t, locale, council }: { t: T; locale: Locale; council: Council }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCouncil, {});
  const v = state.values ?? {};
  const g = t.grades;
  const closed = council.council.state === "closed";
  const k = council.scale;
  const n2 = (x: number | null) => (x === null ? "—" : x.toFixed(2));
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={council.class.id} />
      <input type="hidden" name="term" value={council.term} />
      <fieldset disabled={closed} className="grid gap-3 sm:grid-cols-3">
        <Field label={g.councilDate}><input type="date" name="date" dir="ltr" defaultValue={v.date ?? council.council.date ?? ""} className={inputClass} /></Field>
        <div className="sm:col-span-2"><Field label={g.attendees} help={g.attendeesHelp}>
          <textarea name="attendees" rows={2} maxLength={2000} defaultValue={v.attendees ?? council.council.attendees} className={inputClass} />
        </Field></div>
        <div className="sm:col-span-3"><Field label={g.councilNotes}>
          <textarea name="notes" rows={3} maxLength={4000} defaultValue={v.notes ?? council.council.notes} className={inputClass} />
        </Field></div>
      </fieldset>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 pe-3 text-start font-medium">{g.rank}</th>
              <th className="py-2 text-start font-medium">{t.students.name}</th>
              <th className="px-2 py-2 text-end font-medium">{g.general} <span className="opacity-75">/ {k}</span></th>
              <th className="px-2 py-2 text-end font-medium">{g.change}</th>
              <th className="px-2 py-2 text-start font-medium">{g.mention}</th>
              <th className="px-2 py-2 text-center font-medium">{g.absences}</th>
              <th className="px-2 py-2 text-center font-medium">{g.incidents}</th>
              <th className="px-2 py-2 text-start font-medium">{g.decision}</th>
              <th className="py-2 text-start font-medium">{g.remark}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {[...council.pupils].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || a.name.localeCompare(b.name)).map((p) => (
              <tr key={p.id} className="border-b border-sand-100 align-middle last:border-0">
                <td className="py-2 font-semibold tabular-nums"><input type="hidden" name="pupil" value={p.id} />{p.rank ?? "—"}</td>
                <td className="py-2">
                  <Link href={`/${locale}/school/students/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                  {p.risk.length > 0 && <span className="ms-2"><Badge tone="warning">{g.riskShort}</Badge></span>}
                </td>
                <td className="px-2 py-2 text-end font-bold tabular-nums">{n2(p.average)}</td>
                <td className={`px-2 py-2 text-end tabular-nums ${p.delta !== null && p.delta < 0 ? "text-danger-700" : "text-ink-500"}`}><bdi dir="ltr">{p.delta === null ? "" : `${p.delta > 0 ? "+" : ""}${p.delta.toFixed(2)}`}</bdi></td>
                <td className="px-2 py-2">{p.mention && <Badge tone={MENTION_TONE[p.mention]}>{g.mentions[p.mention]}</Badge>}</td>
                <td className="px-2 py-2 text-center tabular-nums" dir="ltr">{p.absent}{p.unjustified > 0 ? ` (${p.unjustified})` : ""}</td>
                <td className="px-2 py-2 text-center tabular-nums">{p.incidents || ""}</td>
                <td className="px-2 py-2">
                  <select name={`distinction_${p.id}`} disabled={closed} defaultValue={v[`distinction_${p.id}`] ?? p.distinction ?? ""} aria-label={`${g.decision} ${p.name}`} className={`${inputClass} w-40 py-1.5 text-xs`}>
                    <option value="">—</option>
                    {DISTINCTIONS.map((d) => <option key={d} value={d}>{g.distinctions[d]}</option>)}
                  </select>
                  {p.suggested && p.suggested !== p.distinction && <span className="mt-1 block text-xs text-ink-500">{g.proposed.replace("{d}", g.distinctions[p.suggested])}</span>}
                </td>
                <td className="py-2"><input name={`remark_${p.id}`} disabled={closed} defaultValue={v[`remark_${p.id}`] ?? p.remark} maxLength={500} aria-label={`${g.remark} ${p.name}`} className={`${inputClass} min-w-56 py-1.5 text-xs`} /></td>
                <td className="whitespace-nowrap py-2 ps-3 text-end"><a href={`/${locale}/school/report-card/${p.id}/${council.term}`} className="text-xs font-semibold text-brand-700 hover:underline">{g.reportCard}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNote t={t} error={state.error} />
      {!closed && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={pending}>{pending ? t.form.working : g.saveCouncil}</Button>
          <Button variant="secondary" name="suggest" value="1" disabled={pending}>{g.applyProposals}</Button>
        </div>
      )}
    </form>
  );
}

/** The director closes the council (decisions and remarks are then fixed) or reopens it. */
export function CloseCouncilForm({ t, locale, council }: { t: T; locale: Locale; council: Council }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(closeCouncil, {});
  const closed = council.council.state === "closed";
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="class" value={council.class.id} />
      <input type="hidden" name="term" value={council.term} />
      <input type="hidden" name="close" value={closed ? "0" : "1"} />
      <ErrorNote t={t} error={state.error} />
      <Button variant={closed ? "secondary" : "primary"} disabled={pending}>{pending ? t.form.working : closed ? t.grades.reopenCouncil : t.grades.closeCouncil}</Button>
    </form>
  );
}
