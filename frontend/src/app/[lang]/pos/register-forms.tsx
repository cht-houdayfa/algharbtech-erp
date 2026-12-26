"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { createRegister, openRegister, setCredit, type PosFormState } from "./actions";

function ErrorLine({ t, error }: { t: Dictionary["pos"]; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

/** Opens a till's session with the cash found in the drawer. */
export function OpenForm({ t, locale, register }: { t: Dictionary["pos"]; locale: Locale; register: number }) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(openRegister, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="register" value={register} />
      <Field label={t.openingCash} help={t.openingHelp}>
        <input name="cash" inputMode="decimal" dir="ltr" defaultValue="0" className={inputClass} />
      </Field>
      <ErrorLine t={t} error={state.error} />
      <Button disabled={pending}>{pending ? t.working : t.open}</Button>
    </form>
  );
}

export function CreateForm({ t, locale, warehouses }: { t: Dictionary["pos"]; locale: Locale; warehouses: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(createRegister, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <Field label={t.registerName}><input name="name" required maxLength={64} placeholder={t.registerPlaceholder} className={inputClass} /></Field>
      {warehouses.length > 1 && (
        <Field label={t.warehouse}>
          <select name="warehouse" className={inputClass}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </Field>
      )}
      <ErrorLine t={t} error={state.error} />
      <Button variant="secondary" disabled={pending}>{pending ? t.working : t.create}</Button>
    </form>
  );
}

/** Turns selling on credit on or off; only while the till is closed (Odoo's own rule). */
export function CreditToggle({ t, locale, register, enabled }: { t: Dictionary["pos"]; locale: Locale; register: number; enabled: boolean }) {
  const [state, action, pending] = useActionState<PosFormState, FormData>(setCredit, {});
  return (
    <form action={action} className="mt-3 flex flex-col gap-2 border-t border-sand-100 pt-3 text-sm">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="register" value={register} />
      <input type="hidden" name="enabled" value={enabled ? "" : "1"} />
      <div className="flex items-center justify-between gap-2">
        <span>{enabled ? t.credit.on : t.credit.off}</span>
        <button disabled={pending} className="font-semibold text-brand-700 hover:underline disabled:opacity-50">{enabled ? t.credit.turnOff : t.credit.turnOn}</button>
      </div>
      <ErrorLine t={t} error={state.error} />
    </form>
  );
}
