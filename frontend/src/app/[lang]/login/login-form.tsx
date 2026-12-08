"use client";

import { useActionState } from "react";
import { login, type LoginState } from "@/app/auth-actions";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

export function LoginForm({ t, locale, defaultLogin }: { t: Dictionary["login"]; locale: Locale; defaultLogin?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, defaultLogin ? { login: defaultLogin } : {});
  const totp = state.step === "totp";
  const error = state.error
    ? t.errors[state.error].replace("{minutes}", String(state.minutes ?? ""))
    : null;

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      {totp ? (
        <>
          <input type="hidden" name="step" value="totp" />
          <p className="text-sm text-ink-700">{t.totpHelp}</p>
          <Field label={t.code}>
            <input key="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
              required autoFocus dir="ltr" className={`${inputClass} text-center text-2xl tracking-[0.5em]`} />
          </Field>
        </>
      ) : (
        <>
          <Field label={t.login}>
            <input key={state.login} name="login" autoComplete="username" required dir="ltr" defaultValue={state.login} className={inputClass} />
          </Field>
          <Field label={t.password}>
            <input name="password" type="password" autoComplete="current-password" required dir="ltr" className={inputClass} />
          </Field>
        </>
      )}
      {error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p>}
      <Button type="submit" disabled={pending} className="mt-2">{pending ? t.submitting : totp ? t.verify : t.submit}</Button>
    </form>
  );
}
