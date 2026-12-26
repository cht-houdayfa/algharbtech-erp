"use client";

import { useActionState } from "react";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Decision, Distinction, ReenrolLine, YearEnd } from "@/lib/school";
import { DECISION_TONE, DISTINCTION_TONE } from "@/lib/school-query";
import { billReenrolment, reenrolPupils, reopenYear, startYear, yearDecisions, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
const DECISIONS: Decision[] = ["promoted", "repeat", "graduated", "left"];
const avg = (n: number | null, scale = 20) => (n === null ? "—" : ((n * scale) / 20).toFixed(2));

/** The class council decision of one term, under that term's average. */
function DistinctionMark({ t, d }: { t: T; d?: Distinction | null }) {
  return d ? <span className="mt-1 block"><Badge tone={DISTINCTION_TONE[d]}>{t.grades.distinctions[d]}</Badge></span> : null;
}

/** The class council: each pupil's yearly average and the decision, proposed from the pass average. */
export function DecisionsForm({ t, locale, data }: { t: T; locale: Locale; data: YearEnd }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(yearDecisions, {});
  const v = state.values ?? {};
  const year = data.year!;
  const manager = data.manager;
  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={year.id} />
      {data.classes.map((cls) => (
        <section key={cls.id}>
          <h3 className="mb-2 font-semibold">{cls.name} <span className="text-sm font-normal text-ink-500">· {cls.level_name} → {cls.next_level_name || (cls.last_level ? t.yearEnd.lastLevel : <span className="text-warning-700">{t.yearEnd.nextUnset}</span>)}</span></h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{t.grades.rank}</th>
                  <th className="py-2 text-start font-medium">{t.students.name}</th>
                  <th className="px-2 py-2 text-end font-medium">{t.grades.terms["1"]}</th>
                  <th className="px-2 py-2 text-end font-medium">{t.grades.terms["2"]}</th>
                  <th className="px-2 py-2 text-end font-medium">{t.yearEnd.yearly} <span className="opacity-75">/ {cls.scale ?? 20}</span></th>
                  <th className="px-2 py-2 text-start font-medium">{t.yearEnd.proposed}</th>
                  <th className="py-2 text-start font-medium">{t.yearEnd.decision}</th>
                </tr>
              </thead>
              <tbody>
                {[...cls.pupils].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((p) => (
                  <tr key={p.id} className="border-b border-sand-100 last:border-0">
                    <td className="py-2 font-semibold tabular-nums">{p.rank ?? "—"}</td>
                    <td className="py-2 font-medium"><input type="hidden" name="pupil" value={p.id} />{p.name}</td>
                    <td className="px-2 py-2 text-end tabular-nums">{avg(p.average_1, cls.scale)}<DistinctionMark t={t} d={p.distinction_1} /></td>
                    <td className="px-2 py-2 text-end tabular-nums">{avg(p.average_2, cls.scale)}<DistinctionMark t={t} d={p.distinction_2} /></td>
                    <td className="px-2 py-2 text-end font-bold tabular-nums">{avg(p.average, cls.scale)}</td>
                    <td className="px-2 py-2">{p.proposed ? <Badge tone={DECISION_TONE[p.proposed]}>{t.yearEnd.decisions[p.proposed]}</Badge> : <span className="text-xs text-warning-700">{p.average === null ? t.yearEnd.noMarks : t.yearEnd.nextUnset}</span>}</td>
                    <td className="py-2">
                      {manager ? (
                        <select name={`d_${p.id}`} defaultValue={v[String(p.id)] ?? p.decision ?? ""} aria-label={`${t.yearEnd.decision} ${p.name}`} className={`${inputClass} min-w-32 py-1.5 text-xs`}>
                          <option value="">—</option>
                          {DECISIONS.map((d) => <option key={d} value={d} disabled={(d === "promoted" && !cls.next_level_name) || (d === "graduated" && !cls.last_level)}>{t.yearEnd.decisions[d]}</option>)}
                        </select>
                      ) : p.decision ? <Badge tone={DECISION_TONE[p.decision]}>{t.yearEnd.decisions[p.decision]}</Badge> : "—"}
                      {p.saved && manager && <span className="ms-2 text-xs text-ink-500">{t.yearEnd.saved}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <ErrorNote t={t} error={state.error} />
      {manager && (
        <div className="flex flex-wrap items-center gap-3 border-t border-sand-200 pt-4">
          <Button name="intent" value="save" variant="secondary" disabled={pending}>{t.yearEnd.save}</Button>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="1" className="size-4 accent-brand-600" />{t.yearEnd.confirmClose}</label>
          <Button name="intent" value="close" disabled={pending}>{pending ? t.form.working : t.yearEnd.close}</Button>
        </div>
      )}
    </form>
  );
}

export function ReopenForm({ t, locale, yearId }: { t: T; locale: Locale; yearId: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(reopenYear, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={yearId} />
      <ErrorNote t={t} error={state.error} />
      <Button variant="secondary" disabled={pending}>{t.yearEnd.reopen}</Button>
    </form>
  );
}

/** Seats of the next year: the class proposed keeps last year's section when it has room. */
export function ReenrolForm({ t, locale, yearId, toYearId, lines, money, insurance }: {
  t: T; locale: Locale; yearId: number; toYearId: number; lines: ReenrolLine[]; money: Record<number, string>; insurance: Record<number, string>;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(reenrolPupils, {});
  const v = state.values ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={yearId} />
      <input type="hidden" name="to" value={toYearId} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 text-start font-medium">{t.students.name}</th>
              <th className="px-2 py-2 text-start font-medium">{t.yearEnd.from}</th>
              <th className="px-2 py-2 text-start font-medium">{t.yearEnd.decision}</th>
              <th className="px-2 py-2 text-start font-medium">{t.yearEnd.toLevel}</th>
              <th className="px-2 py-2 text-start font-medium">{t.yearEnd.toClass}</th>
              <th className="px-2 py-2 text-end font-medium">{t.yearEnd.fee}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id} className="border-b border-sand-100 last:border-0">
                <td className="py-2 font-medium"><input type="hidden" name="pupil" value={l.id} />{l.name}</td>
                <td className="px-2 py-2" dir="ltr">{l.class_name}</td>
                <td className="px-2 py-2"><Badge tone={DECISION_TONE[l.decision]}>{t.yearEnd.decisions[l.decision]}</Badge></td>
                <td className="px-2 py-2">{l.level_name || "—"}</td>
                <td className="px-2 py-2">
                  {l.moved ? <span className="font-semibold">{l.classes.find((c) => c.id === l.class_id)?.name ?? "—"} <Badge tone="success">{t.yearEnd.moved}</Badge></span> : l.classes.length === 0 ? (
                    <span className="text-xs text-warning-700">{t.yearEnd.noClass.replace("{level}", l.level_name || "—")}</span>
                  ) : (
                    <select name={`c_${l.id}`} defaultValue={v[`c_${l.id}`] ?? String(l.class_id ?? l.proposed_class_id ?? "")} aria-label={`${t.yearEnd.toClass} ${l.name}`} className={`${inputClass} min-w-32 py-1.5 text-xs`}>
                      <option value="">{t.yearEnd.notReenrolled}</option>
                      {l.classes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.free !== null ? ` (${t.yearEnd.free.replace("{n}", String(c.free))})` : ""}</option>)}
                    </select>
                  )}
                  {!l.moved && l.class_id && <span className="ms-2 text-xs text-success-700">✓ {t.yearEnd.reserved}</span>}
                </td>
                <td className="px-2 py-2 text-end tabular-nums">
                  {money[l.id]} {l.billed && <Badge tone="success">{t.yearEnd.billed}</Badge>}
                  {insurance[l.id] && <p className="text-xs text-ink-500">{t.yearEnd.withInsurance.replace("{amount}", insurance[l.id])}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.yearEnd.reenrol}</Button>
    </form>
  );
}

export function ReenrolBillForm({ t, locale, yearId, toYearId, families, total }: {
  t: T; locale: Locale; yearId: number; toYearId: number; families: number; total: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(billReenrolment, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={yearId} />
      <input type="hidden" name="to" value={toYearId} />
      <Field label={t.billing.invoiceDate}>
        <input name="invoice_date" type="date" dir="ltr" defaultValue={state.values?.invoice_date ?? new Date().toISOString().slice(0, 10)} className={inputClass} />
      </Field>
      <Button disabled={pending || families === 0}>{pending ? t.billing.working : t.yearEnd.bill.replace("{n}", String(families)).replace("{total}", total)}</Button>
      <div className="w-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function StartYearForm({ t, locale, yearId, toYearId }: { t: T; locale: Locale; yearId: number; toYearId: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(startYear, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={yearId} />
      <input type="hidden" name="to" value={toYearId} />
      <Button variant="secondary" disabled={pending}>{t.yearEnd.startNow}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
