"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { cashMove, type PosFormState } from "../../actions";

/** Cash put in the drawer (change float) or taken out (bank deposit, small purchase). */
export function CashMoveForm({ t, locale, session }: { t: Dictionary["pos"]; locale: Locale; session: number }) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(cashMove, {});
  const known = t.errors as Record<string, string>;
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-sand-200 pt-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="session" value={session} />
      <div className="flex gap-2 text-sm">
        {(["in", "out"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1.5"><input type="radio" name="kind" value={k} defaultChecked={k === "in"} className="accent-brand-600" />{t.moveKinds[k]}</label>
        ))}
      </div>
      <Field label={t.amount}><input name="amount" inputMode="decimal" dir="ltr" required className={inputClass} /></Field>
      <Field label={t.reason}><input name="reason" required maxLength={100} placeholder={t.reasonPlaceholder} className={inputClass} /></Field>
      {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
      <Button variant="secondary" disabled={pending}>{pending ? t.working : t.recordMove}</Button>
    </form>
  );
}
