"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { DocKind, InsuranceInfo, SchoolFees } from "@/lib/school";
import { cancelContract, issueContracts, publishFees, saveContractClauses, saveDocRequest, saveFees, saveInsurance, setDocRequest, signContractPaper,
  type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];
type Action = (prev: SchoolFormState, form: FormData) => Promise<SchoolFormState>;

/** A one-button form with hidden fields (and its error under it). */
function ActionButton({ t, locale, action: act, fields, label, tone = "primary", confirm }: {
  t: T; locale: Locale; action: Action; fields: Record<string, string | number>; label: string; tone?: "primary" | "secondary"; confirm?: string;
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(act, {});
  return (
    <form action={action} className="flex flex-col gap-1" onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Button variant={tone} className="w-fit" disabled={pending}>{pending ? t.form.working : label}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function IssueContractsButton({ t, locale, year, student, label }: { t: T; locale: Locale; year: number; student?: number; label: string }) {
  return <ActionButton t={t} locale={locale} action={issueContracts} fields={student ? { year, student } : { year }} label={label} tone={student ? "secondary" : "primary"} />;
}

export function CancelContractButton({ t, locale, contract }: { t: T; locale: Locale; contract: number }) {
  return <ActionButton t={t} locale={locale} action={cancelContract} fields={{ contract }} label={t.contracts.cancel} tone="secondary" confirm={t.contracts.cancelConfirm} />;
}

/** The office records the signature of the printed contract. */
export function PaperSignForm({ t, locale, contract, guardian, today }: { t: T; locale: Locale; contract: number; guardian: string; today: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(signContractPaper, {});
  const k = t.contracts;
  const v = { signer: guardian, signed_on: today, ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="contract" value={contract} />
      <Field label={k.signerName}><input name="signer" required maxLength={120} defaultValue={v.signer} className={inputClass} /></Field>
      <Field label={k.signedOn}><input name="signed_on" type="date" required max={today} dir="ltr" defaultValue={v.signed_on} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.recordPaper}</Button>
    </form>
  );
}

/** The year's clauses, in the interface language. */
export function ClausesForm({ t, locale, year, text, insurance, manager }: { t: T; locale: Locale; year: number; text: string; insurance: string; manager: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveContractClauses, {});
  const k = t.contracts;
  const v = { text, insurance, ...state.values };
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4" key={JSON.stringify(state.values ?? {})}>
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="year" value={year} />
        <Field label={k.insurance} help={k.insuranceHelp}><input name="insurance" maxLength={300} defaultValue={v.insurance} disabled={!manager} className={inputClass} /></Field>
        <Field label={k.clauses} help={k.clausesHelp}>
          <textarea name="text" rows={24} maxLength={30000} defaultValue={v.text} disabled={!manager} dir="auto" className={`${inputClass} font-mono text-xs leading-relaxed`} />
        </Field>
        <ErrorNote t={t} error={state.error} />
        {manager && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
      </form>
      {manager && <ActionButton t={t} locale={locale} action={saveContractClauses} fields={{ year, reset: "1" }} label={k.reset} tone="secondary" confirm={k.resetConfirm} />}
    </div>
  );
}

/** The insurance contract as families read it in their area. */
export function InsuranceForm({ t, locale, year, info, currency, manager }: { t: T; locale: Locale; year: number; info: InsuranceInfo; currency: string; manager: boolean }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveInsurance, {});
  const k = t.contracts;
  const v = { insurer: info.insurer, premium: info.premium ? String(info.premium) : "", cover: info.cover, steps: info.steps, ...state.values };
  return (
    <form action={action} className="flex flex-col gap-4" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={year} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.insurer}><input name="insurer" maxLength={120} defaultValue={v.insurer} disabled={!manager} dir="auto" className={inputClass} /></Field>
        <Field label={`${k.premium} (${currency})`} help={k.premiumHelp}><input name="premium" inputMode="decimal" dir="ltr" defaultValue={v.premium} disabled={!manager} className={inputClass} /></Field>
      </div>
      <Field label={k.cover} help={k.coverHelp}><textarea name="cover" rows={5} maxLength={3000} dir="auto" defaultValue={v.cover} disabled={!manager} className={inputClass} /></Field>
      <Field label={k.accidentSteps} help={k.accidentStepsHelp}><textarea name="steps" rows={5} maxLength={3000} dir="auto" defaultValue={v.steps} disabled={!manager} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      {manager && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
    </form>
  );
}

/** Each level's fees for the year, beside last year's. */
export function FeesForm({ t, locale, data }: { t: T; locale: Locale; data: SchoolFees }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveFees, {});
  const k = t.contracts;
  const v = (name: string, fallback: string | number) => state.values?.[name] ?? String(fallback);
  const cols = ["tuition", "registration", "reregistration", "insurance"] as const;
  return (
    <form action={action} className="flex flex-col gap-4" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={data.year.id} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-sand-200">
              <th className="py-2 text-start font-medium">{k.level}</th>
              {cols.map((c) => <th key={c} className="px-2 py-2 text-start font-medium">{k.feeCols[c]}</th>)}
              <th className="py-2 text-start font-medium">{k.reason}</th>
            </tr>
          </thead>
          <tbody>
            {data.levels.map((l) => (
              <tr key={l.level_id} className="border-b border-sand-100 align-top last:border-0">
                <td className="py-2 font-medium">{l.name}<input type="hidden" name="level" value={l.level_id} /></td>
                {cols.map((c) => {
                  const before = l.previous?.[c];
                  const up = before !== undefined && l[c] > before;
                  return (
                    <td key={c} className="px-2 py-2">
                      <input name={`${c}_${l.level_id}`} inputMode="decimal" dir="ltr" defaultValue={v(`${c}_${l.level_id}`, l[c])} disabled={!data.manager}
                        aria-label={`${l.name} – ${k.feeCols[c]}`} className={`${inputClass} w-28 py-1.5`} />
                      {before !== undefined && <p className={`mt-1 text-xs ${up ? "text-warning-700" : "text-ink-500"}`}>{k.before} <bdi className="tabular-nums">{before}</bdi></p>}
                    </td>
                  );
                })}
                <td className="py-2"><input name={`reason_${l.level_id}`} maxLength={300} defaultValue={v(`reason_${l.level_id}`, l.reason)} disabled={!data.manager}
                  placeholder={k.reasonHint} aria-label={`${l.name} – ${k.reason}`} className={`${inputClass} min-w-48 py-1.5`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ErrorNote t={t} error={state.error} />
      {data.manager && <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>}
    </form>
  );
}

export function PublishFeesForm({ t, locale, year }: { t: T; locale: Locale; year: number }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(publishFees, {});
  const k = t.contracts;
  return (
    <form action={action} className="flex flex-col gap-3" onSubmit={(e) => { if (!window.confirm(k.publishConfirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="year" value={year} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="email" value="1" className="size-4" /> {k.publishEmail}</label>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.publish}</Button>
    </form>
  );
}

/** A request made at the desk or by phone. */
export function DocRequestForm({ t, locale, kinds, pupils }: { t: T; locale: Locale; kinds: DocKind[]; pupils: { id: number; name: string; class_name: string }[] }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveDocRequest, {});
  const k = t.contracts;
  const v = { student: "", kind: "certificate", note: "", ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3" key={JSON.stringify(state.values ?? {})}>
      <input type="hidden" name="lang" value={locale} />
      <Field label={k.pupil}>
        <select name="student" required defaultValue={v.student} className={inputClass}>
          <option value="">—</option>
          {pupils.map((p) => <option key={p.id} value={p.id}>{p.name}{p.class_name ? ` · ${p.class_name}` : ""}</option>)}
        </select>
      </Field>
      <Field label={k.docKind}>
        <select name="kind" defaultValue={v.kind} className={inputClass}>{kinds.map((x) => <option key={x} value={x}>{k.docKinds[x]}</option>)}</select>
      </Field>
      <Field label={k.note}><input name="note" maxLength={200} defaultValue={v.note} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : k.addRequest}</Button>
    </form>
  );
}

export function DocStateButton({ t, locale, request, state, label }: { t: T; locale: Locale; request: number; state: "done" | "cancelled" | "open"; label: string }) {
  return <ActionButton t={t} locale={locale} action={setDocRequest} fields={{ request, state }} label={label} tone={state === "done" ? "primary" : "secondary"} />;
}
