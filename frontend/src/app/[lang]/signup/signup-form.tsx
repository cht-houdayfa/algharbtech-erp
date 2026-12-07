"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { suggestSlug } from "@/lib/tenant-host";
import { checkAddress, submitSignup, type SignupError, type SignupState } from "./actions";

type T = Dictionary["saas"]["signup"];
const SLUG_ERRORS: SignupError[] = ["slug_format", "slug_reserved", "slug_taken"];

export function SignupForm({ t, locale, plans, plan, root }: {
  t: T; locale: Locale; plans: { code: string; name: string }[]; plan: string; root: string;
}) {
  const [state, action, pending] = useActionState<SignupState, FormData>(submitSignup, {});
  const v = state.values;
  const [slug, setSlug] = useState(v?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(v?.slug));
  const [check, setCheck] = useState<{ slug: string; ok: boolean; error: SignupError | null } | null>(null);
  const [, startCheck] = useTransition();

  const fieldError = (name: SignupError) => (state.error === name ? t.errors[name] : undefined);
  const live = check && check.slug === slug ? check : null;
  const slugError = live && !live.ok && live.error && SLUG_ERRORS.includes(live.error)
    ? t.errors[live.error]
    : state.error && SLUG_ERRORS.includes(state.error) && slug === v?.slug ? t.errors[state.error] : undefined;
  const general = state.error === "limited" || state.error === "unavailable" ? t.errors[state.error] : null;

  function verify(value: string) {
    if (!value) return;
    startCheck(async () => {
      const result = await checkAddress(value);
      setCheck({ slug: value, ...result });
    });
  }

  return (
    <form action={action} className="relative flex flex-col gap-5" noValidate>
      <input type="hidden" name="lang" value={locale} />
      <div aria-hidden className="pointer-events-none absolute size-0 overflow-hidden opacity-0">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-sm font-semibold text-brand-700">{t.sectionCompany}</legend>
        <Field label={t.company} error={fieldError("company")}>
          <input name="company" required defaultValue={v?.company} className={inputClass} aria-invalid={state.error === "company"}
            onChange={(e) => { if (!slugTouched) setSlug(suggestSlug(e.target.value)); }}
            onBlur={() => { if (!slugTouched) verify(slug); }} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.ice} help={t.iceHelp} error={fieldError("ice")}>
            <input name="ice" required inputMode="numeric" maxLength={15} dir="ltr" defaultValue={v?.ice}
              className={inputClass} aria-invalid={state.error === "ice"} />
          </Field>
          <Field label={t.city}>
            <input name="city" defaultValue={v?.city} className={inputClass} />
          </Field>
        </div>
        <Field label={t.address} error={slugError}
          help={live?.ok ? t.available : t.addressHelp.replace("{url}", `${slug || "…"}.${root}`)}>
          <div className="flex items-center gap-0 rounded-xl ring-1 ring-sand-200 focus-within:ring-2 focus-within:ring-brand-500" dir="ltr">
            <input name="slug" required value={slug} maxLength={30} autoCapitalize="none" spellCheck={false}
              aria-invalid={Boolean(slugError)}
              onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }}
              onBlur={() => verify(slug)}
              className="w-full min-w-0 rounded-s-xl bg-white px-3 py-2.5 text-ink-900 focus:outline-none" />
            <span className="shrink-0 pe-3 text-sm text-ink-500">.{root}</span>
          </div>
        </Field>
        {plans.length > 0 && (
          <Field label={t.plan}>
            <select name="plan" defaultValue={v?.plan || plan} className={inputClass}>
              {plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
            </select>
          </Field>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-sm font-semibold text-brand-700">{t.sectionAccount}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.contact} error={fieldError("contact")}>
            <input name="contact" required autoComplete="name" defaultValue={v?.contact} className={inputClass}
              aria-invalid={state.error === "contact"} />
          </Field>
          <Field label={t.phone}>
            <input name="phone" type="tel" autoComplete="tel" dir="ltr" defaultValue={v?.phone} className={inputClass} />
          </Field>
        </div>
        <Field label={t.email} help={t.emailHelp} error={fieldError("email")}>
          <input name="email" type="email" required autoComplete="email" dir="ltr" defaultValue={v?.email}
            className={inputClass} aria-invalid={state.error === "email"} />
        </Field>
        <Field label={t.password} help={t.passwordHelp} error={fieldError("password")}>
          <input name="password" type="password" required minLength={10} autoComplete="new-password" dir="ltr"
            className={inputClass} aria-invalid={state.error === "password"} />
        </Field>
      </fieldset>

      {general && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{general}</p>}
      <p className="text-xs text-ink-500">{t.terms}</p>
      <Button type="submit" disabled={pending}>{pending ? t.submitting : t.submit}</Button>
    </form>
  );
}
