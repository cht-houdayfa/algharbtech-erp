"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { parseAmount } from "@/lib/pos-query";
import { closeSession, type PosFormState } from "../../actions";

/** Closing: the cash counted in the drawer; the difference with what is expected is shown before closing. */
export function CloseForm({ t, locale, session, expected }: { t: Dictionary["pos"]; locale: Locale; session: number; expected: number }) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(closeSession, {});
  const [counted, setCounted] = useState("");
  const value = parseAmount(counted);
  const diff = Number.isFinite(value) ? Math.round((value - expected) * 100) / 100 : null;
  const known = t.errors as Record<string, string>;
  return (
    <form action={action} className="flex flex-col gap-3 border-t border-sand-200 pt-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="session" value={session} />
      <Field label={t.cashCounted} help={t.countHelp}>
        <input name="counted" inputMode="decimal" dir="ltr" required value={counted} onChange={(e) => setCounted(e.target.value)} className={inputClass} />
      </Field>
      {diff !== null && (
        <p className={`text-sm font-medium ${diff ? "text-danger-700" : "text-success-700"}`}>{t.difference}: <bdi>{formatMAD(diff, locale)}</bdi></p>
      )}
      <Field label={t.notes}><input name="notes" maxLength={500} className={inputClass} /></Field>
      {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
      <Button variant="danger" disabled={pending || diff === null}>{pending ? t.working : t.close}</Button>
    </form>
  );
}
