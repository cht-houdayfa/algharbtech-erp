"use client";

import { useActionState } from "react";
import { Badge, Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Teacher, TeacherLogin } from "@/lib/school";
import { CancelInvite } from "@/components/cancel-invite";
import { InviteShare, InviteValidity } from "@/components/invite-share";
import { cancelInvite, deleteAssignment, inviteTeacher, revokeTeacher, saveAssignment, saveRoom, saveTeacher, type InviteState, type SchoolFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["school"];

/** A teacher's file: name, contacts, subjects taught, contract hours. */
export function TeacherForm({ t, locale, teacher }: { t: T; locale: Locale; teacher?: Teacher }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveTeacher, {});
  const v = state.values ?? {};
  const k = t.teachers;
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={locale} />
      {teacher && <input type="hidden" name="id" value={teacher.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={k.name}><input name="name" required maxLength={80} defaultValue={v.name ?? teacher?.name ?? ""} className={inputClass} /></Field>
        <Field label={k.specialty} help={k.specialtyHelp}><input name="specialty" maxLength={120} defaultValue={v.specialty ?? teacher?.specialty ?? ""} className={inputClass} /></Field>
        <Field label={k.phone}><input name="phone" type="tel" dir="ltr" maxLength={32} defaultValue={v.phone ?? teacher?.phone ?? ""} className={inputClass} /></Field>
        <Field label={k.email}><input name="email" type="email" dir="ltr" maxLength={120} defaultValue={v.email ?? teacher?.email ?? ""} className={inputClass} /></Field>
        <Field label={k.contractHours} help={k.contractHoursHelp}>
          <input name="weekly_hours" inputMode="decimal" dir="ltr" maxLength={5} defaultValue={v.weekly_hours ?? (teacher?.weekly_hours ? String(teacher.weekly_hours) : "")} className={inputClass} />
        </Field>
        {teacher && (
          <Field label={k.status}>
            <select name="active" defaultValue={v.active ?? (teacher.active ? "1" : "0")} className={inputClass}>
              <option value="1">{k.active}</option>
              <option value="0">{k.inactive}</option>
            </select>
          </Field>
        )}
      </div>
      <Field label={k.note}><textarea name="note" rows={2} maxLength={500} defaultValue={v.note ?? teacher?.note ?? ""} className={inputClass} /></Field>
      <ErrorNote t={t} error={state.error} />
      <Button className="w-fit" disabled={pending}>{pending ? t.form.working : teacher ? t.setup.save : k.add}</Button>
    </form>
  );
}

export function RoomForm({ t, locale, back, room }: { t: T; locale: Locale; back: string; room?: { id: number; name: string; capacity: number; active: boolean } }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveRoom, {});
  const v = state.values ?? {};
  const k = t.teachers;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      {room && <input type="hidden" name="id" value={room.id} />}
      <div className="min-w-32 flex-1"><Field label={k.room}><input name="name" required maxLength={40} defaultValue={v.name ?? room?.name ?? ""} placeholder={k.roomPlaceholder} className={inputClass} /></Field></div>
      <div className="w-20"><Field label={k.seats}><input name="capacity" inputMode="numeric" dir="ltr" maxLength={4} defaultValue={v.capacity ?? (room ? String(room.capacity) : "")} className={inputClass} /></Field></div>
      <Button variant="secondary" disabled={pending}>{room ? t.setup.save : k.addRoom}</Button>
      <div className="w-full empty:hidden"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

const LOGIN_TONES = { none: "neutral", invited: "warning", active: "success" } as const;

/** Gives the teacher a login to the teachers' area (link emailed and shown to share), or closes it. */
export function TeacherAccess({ t, s, locale, teacher, email, phone, name, login }: {
  t: T; s: Dictionary["share"]; locale: Locale; teacher: number; email: string; phone?: string; name?: string; login: TeacherLogin;
}) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteTeacher, {});
  const [revoked, revoke, revoking] = useActionState<SchoolFormState, FormData>(revokeTeacher, {});
  const k = t.teachers;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={LOGIN_TONES[login.state]}>{k.loginStates[login.state]}</Badge>
        {login.login && <span dir="ltr" className="text-xs text-ink-500">{login.login}</span>}
      </div>
      {!state.url && login.state === "invited" && (
        <InviteValidity t={s} locale={locale} invite={login.invite}>
          <CancelInvite action={cancelInvite} fields={{ lang: locale, kind: "teacher", id: teacher }} label={s.cancel} confirm={s.cancelConfirm}
            errorText={(e) => (t.errors as Record<string, string>)[e] ?? e} />
        </InviteValidity>
      )}
      {state.url ? (
        <div className="rounded-xl bg-success-100 p-3 text-sm text-success-700">
          <p className={state.url === "-" ? "" : "mb-2"}>{state.url === "-" ? k.sentExisting : k.sent}</p>
          {state.url !== "-" && <InviteShare t={s} locale={locale} url={state.url} phone={phone} invite={state.invite} name={name} />}
        </div>
      ) : login.state !== "active" && (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="teacher" value={teacher} />
          <Field label={k.email}>
            <input name="email" type="email" required dir="ltr" defaultValue={state.values?.email ?? email} className={inputClass} />
          </Field>
          <ErrorNote t={t} error={state.error} />
          <Button variant="secondary" disabled={pending}>{pending ? t.form.working : login.state === "none" ? k.invite : k.inviteAgain}</Button>
        </form>
      )}
      {login.state !== "none" && (
        <form action={revoke}>
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="teacher" value={teacher} />
          <ErrorNote t={t} error={revoked.error} />
          <button disabled={revoking} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{k.revoke}</button>
        </form>
      )}
    </div>
  );
}

/** Gives the teacher a subject of a class, with its weekly hours. */
export function AssignmentForm({ t, locale, teacher, back, classes }: {
  t: T; locale: Locale; teacher: number; back: string;
  classes: { id: number; name: string; subjects: { id: number; name: string; teacher: string }[] }[];
}) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(saveAssignment, {});
  const v = state.values ?? {};
  const k = t.teachers;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_7rem_auto] sm:items-end">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="teacher" value={teacher} />
      <Field label={k.classSubject}>
        <select name="class_subject" required defaultValue={v.class_subject ?? ""} className={inputClass}>
          <option value="" disabled>—</option>
          {classes.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {c.subjects.map((s) => (
                <option key={s.id} value={`${c.id}:${s.id}`}>{c.name} · {s.name}{s.teacher ? ` (${s.teacher})` : ""}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field label={k.hoursWeek}><input name="hours" inputMode="decimal" dir="ltr" maxLength={5} defaultValue={v.hours ?? ""} className={inputClass} /></Field>
      <Button variant="secondary" disabled={pending}>{pending ? t.form.working : k.assign}</Button>
      <p className="text-xs text-ink-500 sm:col-span-3">{k.assignHelp}</p>
      <div className="sm:col-span-3"><ErrorNote t={t} error={state.error} /></div>
    </form>
  );
}

export function RemoveAssignment({ t, locale, assignment, back }: { t: T; locale: Locale; assignment: number; back: string }) {
  const [state, action, pending] = useActionState<SchoolFormState, FormData>(deleteAssignment, {});
  return (
    <form action={action} className="inline">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="assignment" value={assignment} />
      <input type="hidden" name="back" value={back} />
      <button disabled={pending} className="text-xs font-semibold text-danger-700 hover:underline disabled:opacity-50">{t.teachers.remove}</button>
      {state.error && <span className="ms-2 text-xs text-danger-700">{state.error}</span>}
    </form>
  );
}
