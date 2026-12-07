"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { approveOrder, rejectOrder, saveRule, type ActionState } from "./actions";

type T = Dictionary["approvals"];

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

/** Approve and reject buttons for one order; `from` brings the user back to the order page instead of the inbox. */
export function Decision({ t, locale, id, from }: { t: T; locale: Locale; id: number; from?: "order" }) {
  const [rejecting, setRejecting] = useState(false);
  const [approveState, approve, approving] = useActionState<ActionState, FormData>(approveOrder, {});
  const [rejectState, reject, sending] = useActionState<ActionState, FormData>(rejectOrder, {});
  const hidden = (
    <>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      {from && <input type="hidden" name="from" value={from} />}
    </>
  );
  if (rejecting) {
    return (
      <form action={reject} className="flex w-full max-w-sm flex-col gap-2">
        {hidden}
        <Field label={t.reason}><textarea name="reason" rows={2} maxLength={1000} required className={inputClass} /></Field>
        <div className="flex gap-2">
          <Button disabled={sending}>{sending ? t.working : t.confirmReject}</Button>
          <Button type="button" variant="secondary" onClick={() => setRejecting(false)}>{t.cancel}</Button>
        </div>
        <ErrorText t={t} error={rejectState.error} />
      </form>
    );
  }
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <form action={approve}>{hidden}<Button disabled={approving}>{approving ? t.working : t.approve}</Button></form>
        <Button type="button" variant="secondary" onClick={() => setRejecting(true)}>{t.reject}</Button>
      </div>
      <ErrorText t={t} error={approveState.error} />
    </div>
  );
}

export function RuleForm({ t, locale, enabled, amount }: { t: T; locale: Locale; enabled: boolean; amount: number }) {
  const [on, setOn] = useState(enabled);
  const [state, action, pending] = useActionState<ActionState, FormData>(saveRule, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" name="enabled" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 accent-brand-600" />
        {t.ruleToggle}
      </label>
      {on && (
        <Field label={t.ruleAmount} help={t.ruleHelp}>
          <input name="amount" type="number" min={1} step="100" required defaultValue={amount || 20000} className={inputClass} />
        </Field>
      )}
      <div><Button variant="secondary" disabled={pending}>{pending ? t.working : t.save}</Button></div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
