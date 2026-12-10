"use client";

import { useActionState } from "react";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ParentAccess as Access } from "@/lib/school";
import { inviteParent, revokeParent, type InviteState, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

const TONES = { none: "neutral", invited: "warning", active: "success", revoked: "neutral" } as const;

/** Invites the guardian to the parents' area (link emailed and shown to share), or closes the access. */
export function ParentAccess({ t, locale, family, email, access }: { t: Dictionary["school"]; locale: Locale; family: number; email: string; access: Access }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteParent, {});
  const [revoked, revoke, revoking] = useActionState<SchoolFormState, FormData>(revokeParent, {});
  const p = t.parentAccess;
  const open = access.state === "invited" || access.state === "active";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={TONES[access.state]}>{p.states[access.state]}</Badge>
        {access.login && <span dir="ltr" className="text-xs text-ink-500">{access.login}</span>}
      </div>
      {state.url ? (
        <div className="rounded-xl bg-success-100 p-3 text-sm text-success-700">
          <p className="mb-2">{p.sent}</p>
          <input readOnly value={state.url} dir="ltr" aria-label={p.link} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} text-xs`} />
        </div>
      ) : access.state !== "active" && (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="family" value={family} />
          <Field label={p.email}>
            <input name="email" type="email" required dir="ltr" defaultValue={state.values?.email ?? email} className={inputClass} />
          </Field>
          <ErrorNote t={t} error={state.error} />
          <Button variant="secondary" disabled={pending}>{pending ? t.form.working : access.state === "none" ? p.invite : p.inviteAgain}</Button>
        </form>
      )}
      {open && (
        <form action={revoke}>
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="family" value={family} />
          <ErrorNote t={t} error={revoked.error} />
          <button disabled={revoking} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{p.revoke}</button>
        </form>
      )}
    </div>
  );
}
