"use client";

import { useActionState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { decideAbsence, markFamilyCalled, type SchoolFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

type T = Dictionary["school"];

/** Accepts the family's reason (the absence becomes justified) or refuses it, with an answer the family reads.
 * Once decided, only the other choice is offered. */
export function DecideReason({ t, locale, alert, back, decided }: { t: T; locale: Locale; alert: number; back: string; decided?: "accepted" | "refused" }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(decideAbsence, {});
  const k = t.attendance.alerts;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="alert" value={alert} />
      <input type="hidden" name="back" value={back} />
      {decided !== "accepted" && <Button name="accept" value="1" className="w-fit" disabled={pending}>{k.accept}</Button>}
      {decided !== "refused" && (
        <>
          <input name="answer" maxLength={200} placeholder={k.answer} aria-label={k.answer} defaultValue={state.values?.answer ?? ""} className={`${inputClass} min-w-48 flex-1`} />
          <button name="accept" value="0" disabled={pending}
            className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-danger-700 ring-1 ring-sand-200 hover:bg-danger-100 disabled:opacity-50">{k.refuse}</button>
        </>
      )}
      <div className="w-full"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function CalledButton({ t, locale, alert, back }: { t: T; locale: Locale; alert: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(markFamilyCalled, {});
  return (
    <form action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="alert" value={alert} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-brand-700 ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">{t.attendance.alerts.called}</button>
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}
