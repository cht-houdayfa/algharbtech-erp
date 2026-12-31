"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Journal, PayrollElement } from "@/lib/payroll";
import { percentValue } from "@/lib/payroll-query";
import type { PayrollState } from "./actions";
import {
  addLine, addRecurring, archiveElement, createAdvance, deleteAdvance, payAdvance, removeLine, removeOvertime, removeRecurring, saveElement,
  saveProfile, setRepayment, updateAdvance,
} from "./more-actions";
import { ErrorText } from "./payroll-forms";

type P = Dictionary["payroll"];
type X = Dictionary["payrollExtra"];
type Action = (prev: PayrollState, form: FormData) => Promise<PayrollState>;

const small = "rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 disabled:opacity-50";

function Lang({ locale }: { locale: Locale }) {
  return <input type="hidden" name="lang" value={locale} />;
}

/** Element choices grouped by kind, so taxable bonuses and exempt allowances are not mixed up. */
function ElementOptions({ x, elements }: { x: X; elements: PayrollElement[] }) {
  return (
    <>
      <option value="">{x.chooseElement}</option>
      {(["taxable", "exempt"] as const).map((kind) => (
        <optgroup key={kind} label={x.kinds[kind]}>
          {elements.filter((e) => e.kind === kind && e.active).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </optgroup>
      ))}
    </>
  );
}

/** A one-button form: remove a line, archive an element, delete an advance... */
export function SmallAction({ p, locale, kind, hidden, label, confirm, danger = false }: {
  p: P; locale: Locale; kind: "removeLine" | "removeOvertime" | "archiveElement" | "removeRecurring" | "deleteAdvance";
  hidden: Record<string, string | number>; label: string; confirm?: string; danger?: boolean;
}) {
  const actions: Record<typeof kind, Action> = { removeLine, removeOvertime, archiveElement, removeRecurring, deleteAdvance };
  const [state, action, pending] = useActionState<PayrollState, FormData>(actions[kind], {});
  return (
    <form action={action} onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <Lang locale={locale} />
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button disabled={pending}
        className={`${small} ${danger ? "bg-danger-100 text-danger-700 ring-danger-100" : "bg-white text-ink-700 ring-sand-200 hover:bg-sand-100"}`}>
        {pending ? p.working : label}
      </button>
      <ErrorText t={p} error={state.error} />
    </form>
  );
}

/** Adds a named bonus or allowance to a draft payslip. */
export function LineForm({ p, x, locale, id, elements }: { p: P; x: X; locale: Locale; id: number; elements: PayrollElement[] }) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(addLine, {});
  const [element, setElement] = useState(state.values?.element ?? "");
  const perDay = elements.find((e) => String(e.id) === element)?.per_day ?? false;
  const invalid = new Set(state.invalid ?? []);
  return (
    <form action={action} className="mt-4 flex flex-col gap-3 border-t border-sand-200 pt-4">
      <Lang locale={locale} />
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field label={x.lines.element} error={invalid.has("element") ? x.chooseElement : undefined}>
          <select name="element" value={element} onChange={(e) => setElement(e.target.value)} className={inputClass}>
            <ElementOptions x={x} elements={elements} />
          </select>
        </Field>
        <Field label={x.lines.amount} error={invalid.has("amount") ? p.invalidValue : undefined}>
          <input name="amount" inputMode="decimal" dir="ltr" defaultValue={state.values?.amount ?? ""} className={`${inputClass} tabular-nums`} />
        </Field>
        {perDay && (
          <Field label={x.lines.days} help={x.lines.daysHelp} error={invalid.has("days") ? p.invalidValue : undefined}>
            <input name="days" inputMode="decimal" dir="ltr" defaultValue={state.values?.days ?? ""} placeholder="26" className={`${inputClass} tabular-nums`} />
          </Field>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="recurring" value="1" className="size-4 accent-brand-600" />{x.lines.recurring}
      </label>
      <ErrorText t={p} error={state.error} />
      <div><Button variant="secondary" disabled={pending}>{pending ? p.working : x.lines.add}</Button></div>
    </form>
  );
}

/** This month's instalment of an advance; 0 skips the month. */
export function RepaymentForm({ p, x, locale, id, repayment, amount }: {
  p: P; x: X; locale: Locale; id: number; repayment: number; amount: number;
}) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(setRepayment, {});
  return (
    <form action={action} className="flex items-start gap-2">
      <Lang locale={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="repayment" value={repayment} />
      <div className="w-32">
        <input name="amount" inputMode="decimal" dir="ltr" aria-label={x.repayments.amount} defaultValue={state.values?.amount ?? String(amount)}
          aria-invalid={Boolean(state.invalid?.length)} className={`${inputClass} py-1.5 tabular-nums`} />
      </div>
      <button disabled={pending} className={`${small} bg-white py-2 text-ink-700 ring-sand-200 hover:bg-sand-100`}>
        {pending ? p.working : x.repayments.save}
      </button>
      <ErrorText t={p} error={state.error} />
    </form>
  );
}

/** Creates an element, or edits the one given. */
export function ElementForm({ p, x, locale, element }: { p: P; x: X; locale: Locale; element?: PayrollElement }) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(saveElement, {});
  const v = state.values ?? {};
  const [kind, setKind] = useState(v.kind ?? element?.kind ?? "exempt");
  const invalid = new Set(state.invalid ?? []);
  const cap = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const f = x.elementForm;
  return (
    <form action={action} className="flex flex-col gap-3" key={element?.id ?? "new"}>
      <h2 className="font-semibold">{element ? f.editTitle : f.title}</h2>
      <Lang locale={locale} />
      {element && <input type="hidden" name="element" value={element.id} />}
      <Field label={f.name} error={invalid.has("name") ? f.nameRequired : undefined}>
        <input name="name" maxLength={120} defaultValue={v.name ?? element?.name ?? ""} className={inputClass} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={f.kind}>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={inputClass}>
            <option value="taxable">{x.kinds.taxable}</option>
            <option value="exempt">{x.kinds.exempt}</option>
          </select>
        </Field>
        <Field label={f.code}><input name="code" maxLength={20} dir="ltr" defaultValue={v.code ?? element?.code ?? ""} className={inputClass} /></Field>
      </div>
      {kind === "exempt" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label={f.irCap} error={invalid.has("ir_cap") ? p.invalidValue : undefined}>
              <input name="ir_cap" inputMode="decimal" dir="ltr" defaultValue={v.ir_cap ?? cap(element?.ir_cap)} placeholder={f.noCap} className={`${inputClass} tabular-nums`} />
            </Field>
            <Field label={f.cnssCap} error={invalid.has("cnss_cap") ? p.invalidValue : undefined}>
              <input name="cnss_cap" inputMode="decimal" dir="ltr" defaultValue={v.cnss_cap ?? cap(element?.cnss_cap)} placeholder={f.noCap} className={`${inputClass} tabular-nums`} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="per_day" value="1" defaultChecked={v.per_day ? v.per_day === "1" : element?.per_day} className="size-4 accent-brand-600" />
            {f.perDay}
          </label>
          <p className="text-xs text-ink-500">{f.capsHelp}</p>
        </>
      )}
      <ErrorText t={p} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button disabled={pending}>{pending ? p.working : f.submit}</Button></div>
    </form>
  );
}

const monthOf = (iso: string) => iso.slice(0, 7);

/** A new salary advance or loan, paid at once from a bank or cash journal when one is chosen. */
export function AdvanceForm({ p, x, locale, employees, journals, canPay, today, employee }: {
  p: P; x: X; locale: Locale; employees: { id: number; name: string }[]; journals: Journal[]; canPay: boolean;
  today: string; employee?: number;
}) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(createAdvance, {});
  const v = state.values ?? {};
  const invalid = new Set(state.invalid ?? []);
  const f = x.advanceForm;
  const err = (k: string, msg = p.invalidValue) => (invalid.has(k) ? msg : undefined);
  return (
    <form action={action} className="flex flex-col gap-3">
      <h2 className="font-semibold">{f.title}</h2>
      <Lang locale={locale} />
      <Field label={f.employee} error={err("employee", f.employeeRequired)}>
        <select name="employee" defaultValue={v.employee ?? (employee ? String(employee) : "")} className={inputClass}>
          <option value="">{f.chooseEmployee}</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={f.kind}>
          <select name="kind" defaultValue={v.kind ?? "advance"} className={inputClass}>
            <option value="advance">{x.advanceKinds.advance}</option>
            <option value="loan">{x.advanceKinds.loan}</option>
          </select>
        </Field>
        <Field label={f.date} error={err("date")}>
          <input name="date" type="date" dir="ltr" defaultValue={v.date ?? today} className={inputClass} />
        </Field>
        <Field label={f.amount} error={err("amount")}>
          <input name="amount" inputMode="decimal" dir="ltr" defaultValue={v.amount ?? ""} className={`${inputClass} tabular-nums`} />
        </Field>
        <Field label={f.installment} error={err("installment", f.installmentInvalid)}>
          <input name="installment" inputMode="decimal" dir="ltr" defaultValue={v.installment ?? ""} className={`${inputClass} tabular-nums`} />
        </Field>
        <Field label={f.startMonth} error={err("start_month")}>
          <input name="start_month" type="month" dir="ltr" defaultValue={v.start_month ?? monthOf(today)} className={inputClass} />
        </Field>
        {canPay && (
          <Field label={f.journal}>
            <select name="journal" defaultValue={v.journal ?? ""} className={inputClass}>
              <option value="">{f.notPaid}</option>
              {journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label={f.note}><input name="note" maxLength={200} defaultValue={v.note ?? ""} className={inputClass} /></Field>
      <p className="text-xs text-ink-500">{f.help}</p>
      <ErrorText t={p} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button disabled={pending}>{pending ? p.working : f.submit}</Button></div>
    </form>
  );
}

/** Pays an advance recorded without payment, e.g. one approved from an employee's request. */
export function PayAdvanceForm({ p, x, locale, advance, journals }: { p: P; x: X; locale: Locale; advance: number; journals: Journal[] }) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(payAdvance, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <Lang locale={locale} />
      <input type="hidden" name="advance" value={advance} />
      <Field label={x.advanceForm.journal} error={state.invalid?.length ? p.invalidValue : undefined}>
        <select name="journal" defaultValue={state.values?.journal ?? ""} className={inputClass}>
          <option value="">{x.advanceForm.notPaid}</option>
          {journals.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select>
      </Field>
      <ErrorText t={p} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button disabled={pending}>{pending ? p.working : x.advances.pay}</Button></div>
    </form>
  );
}

export function InstallmentForm({ p, x, locale, advance, installment }: { p: P; x: X; locale: Locale; advance: number; installment: number }) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(updateAdvance, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <Lang locale={locale} />
      <input type="hidden" name="advance" value={advance} />
      <Field label={x.advanceForm.installment} error={state.invalid?.length ? x.advanceForm.installmentInvalid : undefined}>
        <div className="flex gap-2">
          <input name="installment" inputMode="decimal" dir="ltr" defaultValue={state.values?.installment ?? String(installment)} className={`${inputClass} tabular-nums`} />
          <Button variant="secondary" disabled={pending}>{pending ? p.working : x.repayments.save}</Button>
        </div>
      </Field>
      <ErrorText t={p} error={state.error === "invalid" ? undefined : state.error} />
    </form>
  );
}

/** Retirement and health insurance contributions of an employee, copied onto each new payslip. */
export function ProfileForm({ p, x, locale, employee, values }: {
  p: P; x: X; locale: Locale; employee: number;
  values: { cimr_rate: number; cimr_employer_rate: number; mutual_employee: number; mutual_employer: number };
}) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(saveProfile, {});
  const invalid = new Set(state.invalid ?? []);
  const shown: Record<string, string> = {
    cimr_rate: percentValue(values.cimr_rate), cimr_employer_rate: percentValue(values.cimr_employer_rate),
    mutual_employee: String(values.mutual_employee), mutual_employer: String(values.mutual_employer),
  };
  return (
    <form action={action} className="flex flex-col gap-3">
      <Lang locale={locale} />
      <input type="hidden" name="employee" value={employee} />
      <div className="grid gap-3 sm:grid-cols-2">
        {(["cimr_rate", "cimr_employer_rate", "mutual_employee", "mutual_employer"] as const).map((k) => (
          <Field key={k} label={p.inputs[k]} error={invalid.has(k) ? (k.startsWith("cimr") ? x.profile.rateInvalid : p.invalidValue) : undefined}>
            <input name={k} inputMode="decimal" dir="ltr" defaultValue={state.values?.[k] ?? shown[k]} className={`${inputClass} tabular-nums`} />
          </Field>
        ))}
      </div>
      <p className="text-xs text-ink-500">{x.profile.help}</p>
      <ErrorText t={p} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button disabled={pending}>{pending ? p.working : x.profile.save}</Button></div>
    </form>
  );
}

export function RecurringForm({ p, x, locale, employee, elements }: { p: P; x: X; locale: Locale; employee: number; elements: PayrollElement[] }) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(addRecurring, {});
  const invalid = new Set(state.invalid ?? []);
  return (
    <form action={action} className="mt-4 flex flex-col gap-3 border-t border-sand-200 pt-4">
      <Lang locale={locale} />
      <input type="hidden" name="employee" value={employee} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label={x.lines.element} error={invalid.has("element") ? x.chooseElement : undefined}>
          <select name="element" defaultValue={state.values?.element ?? ""} className={inputClass}><ElementOptions x={x} elements={elements} /></select>
        </Field>
        <Field label={x.profile.monthly} error={invalid.has("amount") ? p.invalidValue : undefined}>
          <input name="amount" inputMode="decimal" dir="ltr" defaultValue={state.values?.amount ?? ""} className={`${inputClass} tabular-nums`} />
        </Field>
      </div>
      <ErrorText t={p} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button variant="secondary" disabled={pending}>{pending ? p.working : x.profile.addRecurring}</Button></div>
    </form>
  );
}

export function ExtraDoneBanner({ x }: { x: X }) {
  const done = useSearchParams().get("done");
  const texts = x.done as Record<string, string>;
  if (!done || !texts[done]) return null;
  return <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{texts[done]}</p>;
}
