"use client";

import { startTransition, useActionState, useState, type ReactNode } from "react";
import { InviteShare } from "@/components/invite-share";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import type { ExpenseLine, MoneyLimits } from "@/lib/selfservice";
import { clockTime, EXPENSE_CATEGORIES, isMoneyCode } from "@/lib/selfservice-codes";
import { shrinkImage } from "@/lib/shrink-image";
import { selfAction, type ActionState } from "./actions";

type T = Dictionary["me"];
const MAX_UPLOAD = 5 * 1024 * 1024;
type Variant = "primary" | "secondary" | "ghost" | "danger";

function Failure({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  return <p role="alert" className="w-full rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error === "file" ? t.fileTooBig : error}</p>;
}

/** Submitted by hand so that what was typed stays in the fields when Odoo refuses it. */
function useSelfForm(confirm?: string) {
  const [state, action, pending] = useActionState<ActionState, FormData>(selfAction, {});
  const [preparing, setPreparing] = useState(false);
  const [tooBig, setTooBig] = useState(false);
  const onSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const data = new FormData(e.currentTarget, e.nativeEvent.submitter);
    setPreparing(true);
    let size = 0;
    for (const [name, value] of [...data.entries()]) {
      if (!(value instanceof File) || !value.size) continue;
      const file = await shrinkImage(value);
      size += file.size;
      data.set(name, file);
    }
    setPreparing(false);
    setTooBig(size > MAX_UPLOAD); // the server would refuse the whole request without saying why
    if (size <= MAX_UPLOAD) startTransition(() => action(data));
  };
  return { state: tooBig ? { error: "file" } : state, pending: pending || preparing, onSubmit };
}

const Hidden = ({ values }: { values: Record<string, string | number> }) => (
  <>{Object.entries(values).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}</>
);

export function ActionForm({ t, locale, op, hidden, label, variant = "primary", confirm, className, children }: {
  t: T; locale: Locale; op: string; hidden?: Record<string, string | number>; label: string; variant?: Variant;
  confirm?: string; className?: string; children?: ReactNode;
}) {
  const { state, pending, onSubmit } = useSelfForm(confirm);
  return (
    <form className={className ?? "flex flex-wrap items-end gap-2"} onSubmit={onSubmit}>
      <Hidden values={{ lang: locale, op, ...hidden }} />
      {children}
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      {state.done && !pending && <span role="status" className="self-center text-sm text-success-700">✓ {t.saved}</span>}
      <Failure t={t} error={state.error} />
    </form>
  );
}

export function DecideForm({ t, locale, requestId, canRefuse }: { t: T; locale: Locale; requestId: number; canRefuse: boolean }) {
  const { state, pending, onSubmit } = useSelfForm();
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <Hidden values={{ lang: locale, op: "decide", request_id: requestId }} />
      <input name="note" maxLength={500} placeholder={t.decisionNote} aria-label={t.decisionNote} className={inputClass} />
      <div className="flex flex-wrap gap-2">
        <Button name="decision" value="approve" disabled={pending}>{t.approve}</Button>
        <Button name="decision" value="return" variant="secondary" disabled={pending}>{t.sendBack}</Button>
        {canRefuse && <Button name="decision" value="reject" variant="danger" disabled={pending}>{t.reject}</Button>}
      </div>
      <Failure t={t} error={state.error} />
    </form>
  );
}

const EVENTS = ["marriage", "child_marriage", "death_close", "death_relative", "circumcision", "surgery"] as const;

export type Start = { id: number; code: string; date_from: string; date_to: string; event: string; note: string; lang: string; amount: number; months: number; hour_from: number; hour_to: number; lines: ExpenseLine[] };

/** A new request, or the correction of one sent back (start). The fields follow the type. */
export function RequestForm({ t, locale, types, start, limits }: {
  t: T; locale: Locale; types: { code: string; name: string }[]; start?: Start; limits?: MoneyLimits | null;
}) {
  const { state, pending, onSubmit } = useSelfForm();
  const [code, setCode] = useState(start?.code ?? types[0]?.code ?? "");
  const certificate = code.startsWith("cert_");
  const money = isMoneyCode(code);
  const limit = !money || !limits ? null : code === "advance"
    ? t.advanceLimit.replace("{amount}", formatMAD(limits.advance_max, locale))
    : t.loanLimit.replace("{amount}", formatMAD(limits.loan_monthly_max, locale));
  const help = (t.help as Record<string, string>)[code];
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Hidden values={{ lang: locale, op: "send", ...(start ? { request_id: start.id, code: start.code } : {}) }} />
      {!start && (
        <div className="sm:col-span-2">
          <Field label={t.type}>
            <select name="code" value={code} onChange={(e) => setCode(e.target.value)} className={inputClass}>
              {types.map((type) => <option key={type.code} value={type.code}>{type.name}</option>)}
            </select>
          </Field>
        </div>
      )}
      {help && <p className="text-sm text-ink-500 sm:col-span-2">{help}</p>}
      {code === "leave_special" && (
        <div className="sm:col-span-2">
          <Field label={t.event}>
            <select name="event" defaultValue={start?.event || "marriage"} className={inputClass}>
              {EVENTS.map((key) => <option key={key} value={key}>{t.events[key]}</option>)}
            </select>
          </Field>
        </div>
      )}
      {limit && <p className="text-sm text-ink-700 sm:col-span-2">{limit}</p>}
      {code === "expense" ? <ExpenseLines t={t} start={start?.lines} /> : money ? (
        <>
          <Field label={t.amount}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={start?.amount || ""} className={`${inputClass} tabular-nums`} /></Field>
          <Field label={t.months}><input name="months" type="number" min={1} max={code === "advance" ? 6 : 60} required key={code} defaultValue={start?.months || (code === "advance" ? 1 : 12)} dir="ltr" className={`${inputClass} tabular-nums`} /></Field>
        </>
      ) : code === "overtime" ? (
        <>
          <div className="sm:col-span-2"><Field label={t.overtimeDay}><input type="date" name="date_from" required defaultValue={start?.date_from} className={inputClass} /></Field></div>
          <Field label={t.hourFrom}><input type="time" name="hour_from" required defaultValue={start ? clockTime(start.hour_from) : ""} className={inputClass} /></Field>
          <Field label={t.hourTo}><input type="time" name="hour_to" required defaultValue={start ? clockTime(start.hour_to) : ""} className={inputClass} /></Field>
        </>
      ) : certificate ? (
        <Field label={t.certificateLang}>
          <select name="cert_lang" defaultValue={start?.lang || "fr"} className={inputClass}>
            <option value="ar">العربية</option>
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </Field>
      ) : (
        <>
          <Field label={t.from}><input type="date" name="date_from" required defaultValue={start?.date_from} className={inputClass} /></Field>
          <Field label={t.to}><input type="date" name="date_to" required defaultValue={start?.date_to} className={inputClass} /></Field>
        </>
      )}
      {!certificate && code !== "leave_annual" && code !== "leave_unpaid" && !money && code !== "expense" && code !== "overtime" && (
        <div className="sm:col-span-2">
          <Field label={t.file} help={code === "leave_sick" ? t.fileSick : t.fileHelp}>
            <input type="file" name="file" accept="application/pdf,image/jpeg,image/png" className={inputClass} />
          </Field>
        </div>
      )}
      <div className="sm:col-span-2">
        <Field label={t.note}><input name="note" maxLength={1000} defaultValue={start?.note} className={inputClass} /></Field>
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Button disabled={pending} className="self-start">{pending ? t.working : start ? t.resend : t.send}</Button>
        <Failure t={t} error={state.error} />
      </div>
    </form>
  );
}

/** The expenses of a claim, each with the photo of its receipt. */
function ExpenseLines({ t, start }: { t: T; start?: ExpenseLine[] }) {
  const [rows, setRows] = useState<(ExpenseLine | { key: number })[]>(() => (start?.length ? start : [{ key: 0 }]));
  const [next, setNext] = useState(1);
  const today = new Date().toLocaleDateString("en-CA");
  return (
    <div className="flex flex-col gap-3 sm:col-span-2">
      <input type="hidden" name="line_count" value={rows.length} />
      {rows.map((row, i) => {
        const old = "id" in row ? row : undefined;
        return (
          <fieldset key={old ? `old-${old.id}` : (row as { key: number }).key} className="grid gap-3 rounded-xl p-3 ring-1 ring-sand-200 sm:grid-cols-2">
            <legend className="px-1 text-sm font-semibold">{t.expense.replace("{n}", String(i + 1))}</legend>
            {old && <input type="hidden" name={`line_id_${i}`} value={old.id} />}
            <Field label={t.expenseDate}><input type="date" name={`line_date_${i}`} required max={today} defaultValue={old?.date} className={inputClass} /></Field>
            <Field label={t.category}>
              <select name={`line_category_${i}`} defaultValue={old?.category ?? "transport"} className={inputClass}>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t.categories[c]}</option>)}
              </select>
            </Field>
            <Field label={t.amount}><input name={`line_amount_${i}`} inputMode="decimal" dir="ltr" required defaultValue={old?.amount ?? ""} className={`${inputClass} tabular-nums`} /></Field>
            <Field label={t.note}><input name={`line_note_${i}`} maxLength={200} defaultValue={old?.note} className={inputClass} /></Field>
            <div className="sm:col-span-2">
              <Field label={t.receipt} help={old ? t.receiptKept.replace("{name}", old.file_name) : t.fileHelp}>
                <input type="file" name={`line_file_${i}`} required={!old} accept="application/pdf,image/jpeg,image/png" className={inputClass} />
              </Field>
            </div>
            {rows.length > 1 && (
              <Button type="button" variant="ghost" className="justify-self-start" onClick={() => setRows(rows.filter((r) => r !== row))}>{t.remove}</Button>
            )}
          </fieldset>
        );
      })}
      {rows.length < 10 && (
        <Button type="button" variant="secondary" className="self-start" onClick={() => { setRows([...rows, { key: next }]); setNext(next + 1); }}>{t.addExpense}</Button>
      )}
    </div>
  );
}

export function InviteForm({ t, share, locale, employeeId, name, phone, label }: {
  t: T; share: Dictionary["share"]; locale: Locale; employeeId: number; name: string; phone: string; label: string;
}) {
  const { state, pending, onSubmit } = useSelfForm();
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <Hidden values={{ lang: locale, op: "invite", employee_id: employeeId }} />
      <Button variant="secondary" disabled={pending} className="self-start">{pending ? t.working : label}</Button>
      {state.url && <InviteShare t={share} locale={locale} url={state.url} name={name} phone={phone} />}
      {state.done && !state.url && !pending && <p className="text-sm text-ink-500">{t.hasAccount.replace("{login}", state.login ?? "")}</p>}
      <Failure t={t} error={state.error} />
    </form>
  );
}
