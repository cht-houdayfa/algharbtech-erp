"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Role } from "@/lib/settings-form";
import { CancelInvite } from "@/components/cancel-invite";
import { InviteShare, InviteValidity, type InviteInfo } from "@/components/invite-share";
import {
  cancelInviteLink, inviteUser, newInviteLink, saveCompany, setActive, setRoles, uploadLogo, type SettingsState,
} from "./actions";

type T = Dictionary["settings"];
type S = Dictionary["share"];

export function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

function Saved({ t, state }: { t: T; state: SettingsState }) {
  return state.done ? <p role="status" className="text-sm font-medium text-success-700">{t.saved}</p> : null;
}

type FieldSpec = { name: string; kind?: "text" | "number" | "select" | "email"; ltr?: boolean; help?: string };

export function CompanyForm({ t, locale, values, fields, selections, sections, canEdit }: {
  t: T; locale: Locale; values: Record<string, string | number>; fields: string[];
  selections: Record<string, string[]>; sections: { title: string; fields: FieldSpec[] }[]; canEdit: boolean;
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveCompany, {});
  const invalid = new Set(state.invalid ?? []);
  const labels = t.company.fields as Record<string, string>;
  const shownValue = (name: string) => String(state.values?.[name] ?? values[name] ?? "");
  const options = t.company.options as Record<string, string>;
  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="fields" value={fields.join(",")} />
      {sections.map((section) => {
        const shown = section.fields.filter((f) => fields.includes(f.name));
        if (!shown.length) return null;
        return (
          <fieldset key={section.title} disabled={!canEdit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold text-ink-700">{section.title}</legend>
            {shown.map((f) => (
              <Field key={f.name} label={labels[f.name] ?? f.name} help={f.help} error={invalid.has(f.name) ? t.invalidValue : undefined}>
                {f.kind === "select" ? (
                  <select name={f.name} defaultValue={shownValue(f.name)} className={inputClass}>
                    {(selections[f.name] ?? []).map((o) => <option key={o} value={o}>{options[o] ?? o}</option>)}
                  </select>
                ) : (
                  <input name={f.name} defaultValue={shownValue(f.name)} aria-invalid={invalid.has(f.name)}
                    type={f.kind === "email" ? "email" : "text"} inputMode={f.kind === "number" ? "decimal" : undefined}
                    dir={f.ltr ? "ltr" : undefined} className={inputClass} />
                )}
              </Field>
            ))}
          </fieldset>
        );
      })}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={pending}>{pending ? t.working : t.company.save}</Button>
          <Saved t={t} state={state} />
        </div>
      )}
      <ErrorText t={t} error={state.error === "invalid" ? undefined : state.error} />
    </form>
  );
}

export function LogoForm({ t, locale, hasLogo, version }: { t: T; locale: Locale; hasLogo: boolean; version: string }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(uploadLogo, {});
  const [file, setFile] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="grid size-24 place-items-center overflow-hidden rounded-xl bg-sand-100 ring-1 ring-sand-200">
        {hasLogo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={`/${locale}/settings/logo?v=${version}`} alt={t.logo.title} className="max-h-full max-w-full object-contain" />
          : <span className="px-2 text-center text-xs text-ink-500">{t.logo.none}</span>}
      </div>
      <form action={action} className="flex flex-col gap-2">
        <input type="hidden" name="lang" value={locale} />
        <label className="flex cursor-pointer items-center gap-3 text-sm">
          <span className="rounded-xl bg-white px-3 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.logo.choose}</span>
          <span className="text-ink-500"><bdi>{file || t.logo.noFile}</bdi></span>
          <input type="file" name="logo" accept="image/png,image/jpeg" className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0]?.name ?? "")} />
        </label>
        <p className="text-xs text-ink-500">{t.logo.help}</p>
        <div className="flex gap-2">
          <Button disabled={pending}>{pending ? t.working : t.logo.upload}</Button>
          {hasLogo && <Button variant="secondary" name="remove" value="1" disabled={pending}>{t.logo.remove}</Button>}
        </div>
        <ErrorText t={t} error={state.error} />
      </form>
    </div>
  );
}

function RoleChecks({ t, available, selected, name = "roles" }: { t: T; available: Role[]; selected: Role[]; name?: string }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {available.map((r) => (
        <label key={r} className="flex items-center gap-1.5 text-sm" title={t.roleHelp[r]}>
          <input type="checkbox" name={name} value={r} defaultChecked={selected.includes(r)} className="size-4 accent-brand-700" />
          {t.roles[r]}
        </label>
      ))}
    </div>
  );
}

function InviteLink({ t, s, locale, state }: { t: T; s: S; locale: Locale; state: SettingsState }) {
  if (!state.url) return null;
  return (
    <div role="status" className="flex flex-col gap-2 rounded-xl bg-success-100 p-4 text-sm text-success-700">
      <p className="font-semibold">{t.users.linkTitle.replace("{name}", state.name ?? "")}</p>
      <p>{state.emailed ? t.users.emailed : t.users.linkHelp}</p>
      <InviteShare t={s} locale={locale} url={state.url} invite={state.invite} name={state.name} />
    </div>
  );
}

/** "Link valid until ..." on a user still invited, with a way to cancel that link alone. */
export function InviteStatus({ t, s, locale, id, invite }: { t: T; s: S; locale: Locale; id: number; invite: InviteInfo }) {
  return (
    <InviteValidity t={s} locale={locale} invite={invite}>
      <CancelInvite action={cancelInviteLink} fields={{ lang: locale, id }} label={s.cancel} confirm={s.cancelConfirm}
        errorText={(e) => (t.errors as Record<string, string>)[e] ?? e} />
    </InviteValidity>
  );
}

/** The teachers' area for the new account: tied to a teacher's record of the school (chosen, or made from the name). */
function TeacherChoice({ t, teachers, checked, chosen }: { t: T; teachers: { id: number; name: string; email: string }[]; checked: boolean; chosen: string }) {
  const [on, setOn] = useState(checked);
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
      <label className="flex items-center gap-1.5 text-sm" title={t.users.teacherHelp}>
        <input type="checkbox" name="teacher" value="1" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 accent-brand-700" />
        {t.users.school.teacher}
      </label>
      {on && (
        <label className="text-sm"><span className="mb-1 block text-xs text-ink-500">{t.users.teacherRecord}</span>
          <select name="teacher_id" defaultValue={chosen} className={inputClass}>
            <option value="">{t.users.teacherNew}</option>
            {teachers.map((x) => <option key={x.id} value={x.id}>{x.name}{x.email ? ` · ${x.email}` : ""}</option>)}
          </select>
        </label>
      )}
      <p className="text-xs text-ink-500">{t.users.teacherHelp}</p>
    </div>
  );
}

export function InviteForm({ t, s, locale, available, teachers }: {
  t: T; s: S; locale: Locale; available: Role[]; teachers?: { id: number; name: string; email: string }[] | null;
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(inviteUser, {});
  const invalid = new Set(state.invalid ?? []);
  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="available" value={available.join(",")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.users.name} error={invalid.has("name") ? t.invalidValue : undefined}>
            <input name="name" required defaultValue={state.values?.name ?? ""} aria-invalid={invalid.has("name")} className={inputClass} />
          </Field>
          <Field label={t.users.email} error={invalid.has("email") ? t.invalidValue : undefined}>
            <input name="email" type="email" required dir="ltr" defaultValue={state.values?.email ?? ""} aria-invalid={invalid.has("email")} className={inputClass} />
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink-700">{t.users.roles}</span>
          <RoleChecks t={t} available={available} selected={(state.values?.roles ?? "").split(",") as Role[]} />
          {teachers && <TeacherChoice key={state.url ?? state.error ?? "new"} t={t} teachers={teachers} checked={state.values?.teacher === "1"} chosen={state.values?.teacher_id ?? ""} />}
          {invalid.has("roles") && <span className="text-sm text-danger-700">{t.users.pickRole}</span>}
        </div>
        <p className="text-xs text-ink-500">{t.users.inviteHelp}</p>
        <div><Button disabled={pending}>{pending ? t.working : t.users.inviteButton}</Button></div>
        <ErrorText t={t} error={state.error === "invalid" ? undefined : state.error} />
      </form>
      <InviteLink t={t} s={s} locale={locale} state={state} />
    </div>
  );
}

export function RolesForm({ t, locale, id, available, selected, teacher = false }: {
  t: T; locale: Locale; id: number; available: Role[]; selected: Role[]; teacher?: boolean;
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(setRoles, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="available" value={available.join(",")} />
      {teacher && <input type="hidden" name="teacher" value="1" />}
      <RoleChecks t={t} available={available} selected={selected} />
      <div className="flex items-center gap-3">
        <Button variant="secondary" disabled={pending} className="px-3 py-1.5 text-xs">{pending ? t.working : t.users.saveRoles}</Button>
        <Saved t={t} state={state} />
      </div>
      {state.error === "invalid" ? <span className="text-sm text-danger-700">{t.users.pickRole}</span> : <ErrorText t={t} error={state.error} />}
    </form>
  );
}

export function UserButton({ t, s, locale, id, name, kind }: { t: T; s: S; locale: Locale; id: number; name: string; kind: "deactivate" | "reactivate" | "link" }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(kind === "link" ? newInviteLink : setActive, {});
  const label = kind === "link" ? t.users.newLink : kind === "deactivate" ? t.users.deactivate : t.users.reactivate;
  return (
    <div className="flex flex-col gap-2">
      <form action={action} onSubmit={(e) => {
        if (kind === "deactivate" && !window.confirm(t.users.deactivateConfirm.replace("{name}", name))) e.preventDefault();
      }}>
        <input type="hidden" name="lang" value={locale} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="name" value={name} />
        <input type="hidden" name="active" value={kind === "reactivate" ? "1" : "0"} />
        <Button variant="secondary" disabled={pending} className="px-3 py-1.5 text-xs">{pending ? t.working : label}</Button>
      </form>
      <ErrorText t={t} error={state.error} />
      <InviteLink t={t} s={s} locale={locale} state={state} />
    </div>
  );
}
