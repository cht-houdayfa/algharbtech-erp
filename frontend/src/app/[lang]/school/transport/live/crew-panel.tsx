"use client";

import { useActionState } from "react";
import { InviteShare, InviteValidity } from "@/components/invite-share";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { CrewMember } from "@/lib/bus-types";
import { crewAccess, inviteCrew, saveCrew, type CrewInviteState, type SchoolFormState } from "../../actions";
import { ErrorNote } from "../../error-note";

type T = Dictionary["school"];
type B = Dictionary["bus"];

const when = (iso: string | null, locale: Locale) => iso ? new Date(iso).toLocaleString(locale === "ar" ? "ar-MA" : locale === "fr" ? "fr-MA" : "en-GB",
  { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca", numberingSystem: "latn" }) : "";

/** Adds a driver or attendant to a bus (or changes one). */
export function CrewForm({ t, b, locale, buses, member }: { t: T; b: B; locale: Locale; buses: { id: number; name: string }[]; member?: CrewMember }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveCrew, {});
  const v = { name: member?.name ?? "", role: member?.role ?? "driver", phone: member?.phone ?? "", email: member?.email ?? "",
    bus_id: String(member?.bus_id ?? buses[0]?.id ?? ""), ...state.values };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      {member && <input type="hidden" name="id" value={member.id} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label={b.crewName}><input name="name" required maxLength={80} defaultValue={v.name} className={inputClass} /></Field>
        <Field label={b.crewRole}>
          <select key={v.role} name="role" defaultValue={v.role} className={inputClass}>
            <option value="driver">{b.roles.driver}</option>
            <option value="attendant">{b.roles.attendant}</option>
          </select>
        </Field>
        <Field label={b.crewPhone} help={b.crewPhoneHelp}><input name="phone" type="tel" dir="ltr" maxLength={20} defaultValue={v.phone} className={inputClass} /></Field>
        <Field label={b.crewEmail}><input name="email" type="email" dir="ltr" maxLength={120} defaultValue={v.email} className={inputClass} /></Field>
        <Field label={b.crewBus}>
          <select key={v.bus_id} name="bus_id" defaultValue={v.bus_id} className={inputClass}>
            {buses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
      </div>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : member ? t.setup.save : b.crewAdd}</Button>
    </form>
  );
}

/** A crew member's account: open it (activation link to send), sign out every device, close it. */
export function CrewRow({ m, t, b, s, locale, buses }: { m: CrewMember; t: T; b: B; s: Dictionary["share"]; locale: Locale; buses: { id: number; name: string }[] }) {
  const [invite, inviteAction, inviting] = useActionState<CrewInviteState, FormData>(inviteCrew, {});
  const [access, accessAction, working] = useActionState<SchoolFormState, FormData>(crewAccess, {});
  const tone = m.state === "active" ? "success" : m.state === "invited" ? "warning" : "neutral";
  const hidden = (<><input type="hidden" name="lang" value={locale} /><input type="hidden" name="crew" value={m.id} /></>);
  const ask = (text: string) => (e: React.FormEvent) => { if (!window.confirm(text)) e.preventDefault(); };
  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium"><bdi>{m.name}</bdi></span>
        <span className="text-sm text-ink-500">{b.roles[m.role]} · <bdi>{m.bus_name}</bdi>{m.phone && <> · <span dir="ltr">{m.phone}</span></>}</span>
        <Badge tone={tone}>{b.accountStates[m.state]}</Badge>
        {m.login && <span className="text-sm text-ink-500">{b.crewLogin} <bdi dir="ltr" className="font-medium text-ink-700">{m.login}</bdi></span>}
        {m.last_login && <span className="text-sm text-ink-500">{b.lastLogin} <bdi dir="ltr">{when(m.last_login, locale)}</bdi></span>}
        {m.state === "active" && <span className="text-sm text-ink-500">{b.sessions.replace("{n}", String(m.sessions))}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {m.state !== "active" && (
          <form action={inviteAction}>{hidden}
            <Button variant="secondary" disabled={inviting} className="px-3 py-1.5">{m.state === "invited" ? b.inviteAgain : b.invite}</Button>
          </form>
        )}
        {m.state === "invited" && !invite.url && (
          <InviteValidity t={s} locale={locale} invite={m.invite}>
            <form action={accessAction} onSubmit={ask(s.cancelConfirm)}>{hidden}<input type="hidden" name="what" value="cancel_invite" />
              <button disabled={working} className="font-semibold text-danger-700 hover:underline disabled:opacity-50">{s.cancel}</button>
            </form>
          </InviteValidity>
        )}
        {m.state !== "none" && m.sessions > 0 && (
          <form action={accessAction} onSubmit={ask(b.signOutConfirm)}>{hidden}<input type="hidden" name="what" value="sign_out" />
            <button disabled={working} className="font-semibold text-brand-700 hover:underline disabled:opacity-50">{b.signOut}</button>
          </form>
        )}
        {m.state !== "none" && (
          <form action={accessAction} onSubmit={ask(b.revokeConfirm)}>{hidden}<input type="hidden" name="what" value="revoke" />
            <button disabled={working} className="font-semibold text-danger-700 hover:underline disabled:opacity-50">{b.revoke}</button>
          </form>
        )}
        <form action={accessAction} onSubmit={ask(b.deleteConfirm)}>{hidden}<input type="hidden" name="what" value="delete" />
          <button disabled={working} className="text-ink-500 hover:underline disabled:opacity-50">{b.remove}</button>
        </form>
        <details className="w-full">
          <summary className="cursor-pointer text-brand-700">{b.edit}</summary>
          <div className="mt-3"><CrewForm t={t} b={b} locale={locale} buses={buses} member={m} /></div>
        </details>
      </div>
      <ErrorNote t={t} error={invite.error ?? access.error} />
      {invite.login && (
        <div className="rounded-card bg-sand-50 p-3 text-sm ring-1 ring-sand-200">
          <p>{b.inviteDone.replace("{login}", invite.login)}</p>
          {invite.url ? (
            <>
              <p className="mt-1 text-ink-500">{invite.emailed ? b.inviteSendEmailed : b.inviteSend}</p>
              <div className="mt-2"><InviteShare t={s} locale={locale} url={invite.url} phone={m.phone} invite={invite.invite} name={m.name} /></div>
            </>
          ) : <p className="mt-1 text-ink-500">{b.inviteReopened}</p>}
        </div>
      )}
    </li>
  );
}
