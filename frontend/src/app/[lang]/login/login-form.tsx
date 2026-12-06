"use client";

import { useActionState } from "react";
import { login, type LoginState } from "@/app/auth-actions";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

export function LoginForm({ t, locale }: { t: Dictionary["login"]; locale: Locale }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      <Field label={t.login}>
        <input key={state.login} name="login" autoComplete="username" required dir="ltr" defaultValue={state.login} className={inputClass} />
      </Field>
      <Field label={t.password}>
        <input name="password" type="password" autoComplete="current-password" required dir="ltr" className={inputClass} />
      </Field>
      {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{t.errors[state.error]}</p>}
      <Button type="submit" disabled={pending} className="mt-2">{pending ? t.submitting : t.submit}</Button>
    </form>
  );
}
