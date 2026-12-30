"use client";

import { startTransition, useActionState, useState, type ReactNode } from "react";
import { InviteShare } from "@/components/invite-share";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import type { MoneyLimits } from "@/lib/selfservice";
import { isMoneyCode } from "@/lib/selfservice-codes";
import { selfAction, type ActionState } from "./actions";

type T = Dictionary["me"];
type Variant = "primary" | "secondary" | "ghost" | "danger";

function Failure({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  return <p role="alert" className="w-full rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error === "file" ? t.fileTooBig : error}</p>;
}

/** Submitted by hand so that what was typed stays in the fields when Odoo refuses it. */
function useSelfForm(confirm?: string) {
  const [state, action, pending] = useActionState<ActionState, FormData>(selfAction, {});
  const onSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const data = new FormData(e.currentTarget, e.nativeEvent.submitter);
    startTransition(() => action(data));
  };
  return { state, pending, onSubmit };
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

export type Start = { id: number; code: string; date_from: string; date_to: string; event: string; note: string; lang: string; amount: number; months: number };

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
      {money ? (
        <>
          <Field label={t.amount}><input name="amount" inputMode="decimal" dir="ltr" required defaultValue={start?.amount || ""} className={`${inputClass} tabular-nums`} /></Field>
          <Field label={t.months}><input name="months" type="number" min={1} max={code === "advance" ? 6 : 60} required key={code} defaultValue={start?.months || (code === "advance" ? 1 : 12)} dir="ltr" className={`${inputClass} tabular-nums`} /></Field>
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
      {!certificate && code !== "leave_annual" && code !== "leave_unpaid" && !money && (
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
