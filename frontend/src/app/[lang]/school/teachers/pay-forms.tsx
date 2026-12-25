"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { PayMode, TeacherPay } from "@/lib/teacher-pay";
import { ErrorNote } from "../error-note";
import { addExtra, approveHours, deleteExtra, reopenHours, saveWithholding, savePay, toggleLine, type PayFormState } from "./pay-actions";

type T = Dictionary["school"];
type Statement = { statement: number; teacher: number; month: string };

const Hidden = ({ locale, values }: { locale: Locale; values: Record<string, string | number> }) => (
  <>
    <input type="hidden" name="lang" value={locale} />
    {Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
  </>
);

/** How a teacher is paid: a monthly salary, or by the hour as an employee or from outside. */
export function PayForm({ t, locale, teacher, pay }: { t: T; locale: Locale; teacher: number; pay: TeacherPay }) {
  const [state, action, pending] = useActionState<PayFormState, FormData>(savePay, {});
  const [mode, setMode] = useState<PayMode>(pay.mode);
  const k = t.teacherPay;
  return (
    <form action={action} className="flex flex-col gap-3">
      <Hidden locale={locale} values={{ teacher }} />
      <Field label={k.mode}>
        <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as PayMode)} className={inputClass}>
          {(["monthly", "hourly", "fees"] as const).map((m) => <option key={m} value={m}>{k.modes[m]}</option>)}
        </select>
      </Field>
      {mode !== "monthly" && (
        <Field label={k.rate}><input name="rate" inputMode="decimal" dir="ltr" required maxLength={8} defaultValue={pay.rate || ""} className={inputClass} /></Field>
      )}
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : t.setup.save}</Button>
    </form>
  );
}

export function WithholdingForm({ t, locale, month, rate }: { t: T; locale: Locale; month: string; rate: number | null }) {
  const [state, action, pending] = useActionState<PayFormState, FormData>(saveWithholding, {});
  const k = t.teacherPay;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Hidden locale={locale} values={{ month }} />
      <Field label={k.withholding}>
        <input name="rate" inputMode="decimal" dir="ltr" required maxLength={5} defaultValue={rate ?? ""} className={`${inputClass} w-32`} />
      </Field>
      <Button variant="secondary" disabled={pending}>{t.setup.save}</Button>
      <p className="w-full text-xs text-ink-500">{k.withholdingHelp}</p>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function LineToggle({ t, locale, s, line, counted }: { t: T; locale: Locale; s: Statement; line: number; counted: boolean }) {
  const [state, action, pending] = useActionState<PayFormState, FormData>(toggleLine, {});
  return (
    <form action={action}>
      <Hidden locale={locale} values={{ ...s, line, counted: counted ? "0" : "1" }} />
      <button disabled={pending} className="text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50">{counted ? t.teacherPay.leaveOut : t.teacherPay.include}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function DeleteExtra({ t, locale, s, line }: { t: T; locale: Locale; s: Statement; line: number }) {
  const [state, action, pending] = useActionState<PayFormState, FormData>(deleteExtra, {});
  return (
    <form action={action}>
      <Hidden locale={locale} values={{ ...s, line }} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.teacherPay.remove}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function ExtraForm({ t, locale, s, min, max }: { t: T; locale: Locale; s: Statement; min: string; max: string }) {
  const [state, action, pending] = useActionState<PayFormState, FormData>(addExtra, {});
  const k = t.teacherPay;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[11rem_7rem_1fr_auto] sm:items-end">
      <Hidden locale={locale} values={s} />
      <Field label={k.date}><input type="date" name="date" required min={min} max={max} defaultValue={max} dir="ltr" className={inputClass} /></Field>
      <Field label={k.hours}><input name="hours" inputMode="decimal" dir="ltr" required maxLength={5} className={inputClass} /></Field>
      <Field label={k.note}><input name="note" maxLength={200} className={inputClass} /></Field>
      <Button variant="secondary" disabled={pending}>{k.add}</Button>
      <div className="sm:col-span-4"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function StateButton({ t, locale, s, approved }: { t: T; locale: Locale; s: Statement; approved: boolean }) {
  const [state, action, pending] = useActionState<PayFormState, FormData>(approved ? reopenHours : approveHours, {});
  const k = t.teacherPay;
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden locale={locale} values={s} />
      <Button variant={approved ? "secondary" : "primary"} disabled={pending}>{pending ? t.form.working : approved ? k.reopen : k.approve}</Button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
