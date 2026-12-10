"use client";

import { useActionState, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { parseNumber } from "@/lib/mrp-query";
import { cancelProduction, produce, type MrpFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** Records what was made: the quantity, the lot it enters stock with, and whether the rest stays to make. */
export function ProduceForm({ t, locale, mo }: {
  t: Dictionary["mrp"]; locale: Locale; mo: { id: number; qty: number; uom: string; tracking: "none" | "lot" | "serial"; use_expiry: boolean };
}) {
  const p = t.produce;
  const [state, action, pending] = useActionState<MrpFormState, FormData>(produce, {});
  const v = state.values ?? {};
  const [qty, setQty] = useState(v.qty ?? String(mo.qty));
  const n = parseNumber(qty) ?? 0;
  return (
    <Card>
      <form action={action} className="flex flex-col gap-4">
        <h2 className="font-semibold">{p.title}</h2>
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="id" value={mo.id} />
        <Field label={`${p.quantity} (${mo.uom})`}>
          <input name="qty" inputMode="decimal" dir="ltr" required value={qty} onChange={(e) => setQty(e.target.value)} className={inputClass} />
        </Field>
        {mo.tracking === "lot" && (
          <Field label={p.lot} help={p.lotHelp}><input name="lot" maxLength={64} dir="ltr" defaultValue={v.lot ?? ""} className={inputClass} /></Field>
        )}
        {mo.tracking === "serial" && <p className="text-xs text-ink-500">{p.serials}</p>}
        {mo.use_expiry && (
          <Field label={p.expiry} help={p.expiryHelp}><input name="expiry" type="date" dir="ltr" defaultValue={v.expiry ?? ""} className={inputClass} /></Field>
        )}
        {n > 0 && n < mo.qty && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="backorder" value="1" defaultChecked className="size-4 accent-brand-600" />
            {p.backorder.replace("{qty}", String(Math.round((mo.qty - n) * 1000) / 1000))}
          </label>
        )}
        <ErrorNote t={t} error={state.error} />
        <Button disabled={pending}>{pending ? p.working : p.submit}</Button>
      </form>
    </Card>
  );
}

export function CancelForm({ t, locale, id }: { t: Dictionary["mrp"]; locale: Locale; id: number }) {
  const [state, action, pending] = useActionState<MrpFormState, FormData>(cancelProduction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <ErrorNote t={t} error={state.error} />
      <button disabled={pending} className="text-sm font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.cancel}</button>
    </form>
  );
}
