"use client";

import { useActionState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { acceptInvite, type InviteState } from "./actions";

export function InviteForm({ t, locale, token, login }: { t: Dictionary["invite"]; locale: Locale; token: string; login: string }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(acceptInvite, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="username" autoComplete="username" value={login} />
      <Field label={t.password} help={t.help}>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className={inputClass} />
      </Field>
      <Field label={t.confirm}>
        <input name="confirm" type="password" required minLength={8} autoComplete="new-password" dir="ltr" className={inputClass} />
      </Field>
      {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{t.errors[state.error]}</p>}
      <Button disabled={pending}>{pending ? t.working : t.submit}</Button>
    </form>
  );
}
