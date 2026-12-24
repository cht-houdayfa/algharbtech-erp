"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ContractType, EmployeeFile } from "@/lib/payroll";
import type { PayrollState } from "./actions";
import { saveEmployee } from "./more-actions";
import { ErrorText } from "./payroll-forms";

type P = Dictionary["payroll"];
type F = Dictionary["payrollExtra"]["file"];
const MARITAL = ["single", "married", "cohabitant", "widower", "divorced"] as const;

/** The employee's file: add a new employee, or change one. */
export function EmployeeForm({ p, f, locale, contracts, employee }: {
  p: P; f: F; locale: Locale; contracts: ContractType[]; employee?: EmployeeFile;
}) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(saveEmployee, {});
  const invalid = new Set(state.invalid ?? []);
  const value = (k: keyof EmployeeFile) => state.values?.[k] ?? String(employee?.[k] || "");
  const input = (k: keyof EmployeeFile & keyof F["fields"], props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={f.fields[k]} error={invalid.has(k) ? p.invalidValue : undefined}>
      <input name={k} defaultValue={value(k)} className={inputClass} {...props} />
    </Field>
  );
  const group = (title: string, children: React.ReactNode) => (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-sm font-semibold text-ink-700">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </fieldset>
  );
  const marital = value("marital") || "single";
  const contract = value("contract_type_id");
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={locale} />
      {employee && <input type="hidden" name="employee" value={employee.id} />}
      {group(f.identity, <>
        {input("name", { required: true, maxLength: 120 })}
        {input("job", { maxLength: 80 })}
        {input("phone", { type: "tel", dir: "ltr", maxLength: 30 })}
        {input("email", { type: "email", dir: "ltr", maxLength: 120 })}
        {input("cin", { dir: "ltr", maxLength: 30 })}
        {input("cnss", { dir: "ltr", inputMode: "numeric", maxLength: 30 })}
      </>)}
      {group(f.work, <>
        {input("hire_date", { type: "date" })}
        <Field label={f.fields.contract_type_id}>
          <select key={contract} name="contract_type_id" defaultValue={contract} className={inputClass}>
            <option value="">—</option>
            {contracts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {input("wage", { dir: "ltr", inputMode: "decimal" })}
        {input("rib", { dir: "ltr", inputMode: "numeric", maxLength: 60 })}
        <Field label={f.fields.marital}>
          <select key={marital} name="marital" defaultValue={marital} className={inputClass}>
            {MARITAL.map((m) => <option key={m} value={m}>{f.marital[m]}</option>)}
          </select>
        </Field>
        {input("children", { type: "number", min: 0, max: 20, dir: "ltr" })}
      </>)}
      {group(f.driving, <>
        {input("license_number", { dir: "ltr", maxLength: 30 })}
        {input("license_expiry", { type: "date" })}
      </>)}
      {employee && (
        <label className="flex items-center gap-2 text-sm text-ink-700">
          <input type="checkbox" name="left" value="1" />{f.left}
        </label>
      )}
      <ErrorText t={p} error={state.error === "invalid" ? p.invalidValue : state.error} />
      <div><Button disabled={pending}>{pending ? p.working : employee ? f.save : f.add}</Button></div>
    </form>
  );
}
