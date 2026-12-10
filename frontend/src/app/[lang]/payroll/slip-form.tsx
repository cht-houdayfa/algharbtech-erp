"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { PERCENT_INPUTS, percentValue, type SlipInput } from "@/lib/payroll-query";
import { saveInputs, type PayrollState } from "./actions";
import { ErrorText } from "./payroll-forms";

type T = Dictionary["payroll"];
const GROUPS: [keyof T["groups"], SlipInput[]][] = [
  ["salary", ["base_salary", "bonuses", "allowances_exempt"]],
  ["overtime", ["overtime_hours_25", "overtime_hours_50", "overtime_hours_100"]],
  ["absences", ["paid_leave_days", "unpaid_hours", "sick_hours", "cnss_days"]],
  ["family", ["dependents"]],
  ["deductions", ["cimr_rate", "cimr_employer_rate", "mutual_employee", "mutual_employer"]],
];

/** The variable elements of a draft payslip; Odoo recomputes every amount on save. */
export function SlipForm({ t, locale, id, inputs }: { t: T; locale: Locale; id: number; inputs: Record<SlipInput, number> }) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(saveInputs, {});
  const invalid = new Set(state.invalid ?? []);
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      {GROUPS.map(([group, keys]) => (
        <fieldset key={group} className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-ink-700">{t.groups[group]}</legend>
          {keys.map((key) => (
            <Field key={key} label={t.inputs[key]} error={invalid.has(key) ? t.invalidValue : undefined}>
              <input name={key} inputMode="decimal" dir="ltr" defaultValue={state.values?.[key] ?? (PERCENT_INPUTS.has(key) ? percentValue(inputs[key] ?? 0) : String(inputs[key] ?? 0))}
                aria-invalid={invalid.has(key)} className={`${inputClass} tabular-nums`} />
            </Field>
          ))}
        </fieldset>
      ))}
      <p className="text-xs text-ink-500">{t.inputsHelp}</p>
      <ErrorText t={t} error={state.error === "invalid" ? undefined : state.error} />
      <div><Button disabled={pending}>{pending ? t.working : t.save}</Button></div>
    </form>
  );
}
