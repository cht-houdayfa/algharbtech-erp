"use client";

import { useActionState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { addTask, archiveProject, invoiceTime, logTime, moveTask, type ProjectFormState } from "../actions";
import { ErrorNote } from "../error-note";

type T = Dictionary["projects"];

function Hidden({ locale, project }: { locale: Locale; project: number }) {
  return <><input type="hidden" name="lang" value={locale} /><input type="hidden" name="project" value={project} /></>;
}

/** Moves a task to another stage of the board. */
export function MoveForm({ t, locale, project, task, current, stages }: {
  t: T; locale: Locale; project: number; task: number; current: number; stages: { id: number; name: string }[];
}) {
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(moveTask, {});
  return (
    <form action={action} className="mt-2 flex flex-wrap gap-1">
      <Hidden locale={locale} project={project} />
      <input type="hidden" name="task" value={task} />
      {stages.filter((s) => s.id !== current).map((s) => (
        <button key={s.id} name="stage" value={s.id} disabled={pending}
          className="rounded-lg bg-sand-50 px-2 py-1 text-xs font-medium text-ink-700 ring-1 ring-sand-200 hover:bg-sand-100 disabled:opacity-50">
          {t.moveTo.replace("{stage}", s.name)}
        </button>
      ))}
      <ErrorNote t={t} error={state.error} />
    </form>
  );
}

export function TaskForm({ t, locale, project, users }: { t: T; locale: Locale; project: number; users: { id: number; name: string }[] }) {
  const f = t.taskForm;
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(addTask, {});
  const v = state.values ?? {};
  return (
    <Card>
      <form action={action} className="flex flex-col gap-3">
        <h2 className="font-semibold">{f.title}</h2>
        <Hidden locale={locale} project={project} />
        <Field label={f.name}><input name="name" required maxLength={200} defaultValue={v.name ?? ""} className={inputClass} /></Field>
        <Field label={f.user}>
          <select name="user" defaultValue={v.user ?? ""} className={inputClass}>
            <option value="">{t.unassigned}</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.hours}><input name="hours" inputMode="decimal" dir="ltr" defaultValue={v.hours ?? ""} placeholder="0" className={inputClass} /></Field>
          <Field label={f.deadline}><input name="deadline" type="date" dir="ltr" defaultValue={v.deadline ?? ""} className={inputClass} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="priority" value="1" className="size-4 accent-brand-600" />{t.priority}</label>
        <ErrorNote t={t} error={state.error} />
        <Button variant="secondary" disabled={pending}>{pending ? f.working : f.submit}</Button>
      </form>
    </Card>
  );
}

export function LogForm({ t, locale, project, tasks, employees, me, today }: {
  t: T; locale: Locale; project: number; tasks: { id: number; name: string }[];
  employees: { id: number; name: string }[]; me: { id: number; name: string } | false; today: string;
}) {
  const f = t.logForm;
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(logTime, {});
  const v = state.values ?? {};
  if (tasks.length === 0) return null;
  return (
    <Card>
      <form action={action} className="flex flex-col gap-3">
        <h2 className="font-semibold">{f.title}</h2>
        <Hidden locale={locale} project={project} />
        <Field label={t.task}>
          <select name="task" defaultValue={v.task ?? tasks[0].id} className={inputClass}>
            {tasks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        </Field>
        {employees.length > 0 ? (
          <Field label={t.employee}>
            <select name="employee" defaultValue={v.employee ?? (me ? me.id : employees[0].id)} className={inputClass}>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </Field>
        ) : !me && <p className="text-xs text-warning-700">{f.noEmployee}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.date}><input name="date" type="date" dir="ltr" defaultValue={v.date ?? today} className={inputClass} /></Field>
          <Field label={f.hours} help={f.hoursHelp}><input name="hours" inputMode="decimal" dir="ltr" required defaultValue={v.hours ?? ""} className={inputClass} /></Field>
        </div>
        <Field label={f.description}><input name="description" maxLength={200} defaultValue={v.description ?? ""} className={inputClass} /></Field>
        <ErrorNote t={t} error={state.error} />
        <Button disabled={pending}>{pending ? f.working : f.submit}</Button>
      </form>
    </Card>
  );
}

export function InvoiceForm({ t, locale, project }: { t: T; locale: Locale; project: number }) {
  const f = t.invoiceForm;
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(invoiceTime, {});
  const v = state.values ?? {};
  return (
    <Card>
      <form action={action} className="flex flex-col gap-3">
        <h2 className="font-semibold">{f.title}</h2>
        <p className="text-xs text-ink-500">{f.help}</p>
        <Hidden locale={locale} project={project} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.until} help={f.untilHelp}><input name="until" type="date" dir="ltr" defaultValue={v.until ?? ""} className={inputClass} /></Field>
          <Field label={f.vat}>
            <select name="vat" defaultValue={v.vat ?? "20"} className={inputClass}>
              {["20", "10", "0"].map((r) => <option key={r} value={r}>{r} %</option>)}
            </select>
          </Field>
        </div>
        <ErrorNote t={t} error={state.error} />
        <Button disabled={pending}>{pending ? f.working : f.submit}</Button>
      </form>
    </Card>
  );
}

export function ArchiveForm({ t, locale, project, active }: { t: T; locale: Locale; project: number; active: boolean }) {
  const [state, action, pending] = useActionState<ProjectFormState, FormData>(archiveProject, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden locale={locale} project={project} />
      <input type="hidden" name="active" value={active ? "" : "1"} />
      <ErrorNote t={t} error={state.error} />
      <button disabled={pending} className={`text-sm font-semibold hover:underline disabled:opacity-50 ${active ? "text-danger-700" : "text-brand-700"}`}>{active ? t.archive : t.restore}</button>
    </form>
  );
}
