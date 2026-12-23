"use client";

import { useActionState } from "react";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ParentAccess as Access } from "@/lib/school";
import { CancelInvite } from "@/components/cancel-invite";
import { InviteShare, InviteValidity } from "@/components/invite-share";
import { cancelInvite, inviteParent, revokeParent, type InviteState, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

const TONES = { none: "neutral", invited: "warning", active: "success", revoked: "neutral" } as const;

/** Invites the guardian to the parents' area (link emailed and shown to share), or closes the access. */
export function ParentAccess({ t, s, locale, family, email, phone, name, access, second = false }: {
  t: Dictionary["school"]; s: Dictionary["share"]; locale: Locale; family: number; email: string; phone?: string; name?: string; access: Access; second?: boolean;
}) {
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
      {!state.url && access.state === "invited" && (
        <InviteValidity t={s} locale={locale} invite={access.invite}>
          <CancelInvite action={cancelInvite} fields={{ lang: locale, kind: second ? "parent2" : "parent", id: family }} label={s.cancel} confirm={s.cancelConfirm}
            errorText={(e) => (t.errors as Record<string, string>)[e] ?? e} />
        </InviteValidity>
      )}
      {state.url ? (
        <div className="rounded-xl bg-success-100 p-3 text-sm text-success-700">
          <p className="mb-2">{p.sent}</p>
          <InviteShare t={s} locale={locale} url={state.url} phone={phone} invite={state.invite} name={name} />
        </div>
      ) : access.state !== "active" && (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="family" value={family} />
          {second && <input type="hidden" name="second" value="1" />}
          <Field label={second ? p.emailSecond : p.email}>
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
          {second && <input type="hidden" name="second" value="1" />}
          <ErrorNote t={t} error={revoked.error} />
          <button disabled={revoking} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{p.revoke}</button>
        </form>
      )}
    </div>
  );
}
