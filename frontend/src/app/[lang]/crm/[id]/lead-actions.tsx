"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { markLost, markWon, reopen, setStage, type ActionState } from "./actions";

type T = Dictionary["crm"];
type Common = { t: T; locale: Locale; id: number };

function Hidden({ locale, id }: { locale: Locale; id: number }) {
  return (
    <>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
    </>
  );
}

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

/** The open stages as steps; a click moves the opportunity there. */
export function StageSteps({ t, locale, id, stages, current, disabled }: Common & {
  stages: { id: number; name: string }[]; current: number; disabled: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStage, {});
  const index = stages.findIndex((s) => s.id === current);
  return (
    <form action={action} aria-label={t.stage}>
      <Hidden locale={locale} id={id} />
      <ol className="flex flex-wrap gap-1">
        {stages.map((s, i) => {
          const active = s.id === current;
          const done = index >= 0 && i < index;
          return (
            <li key={s.id}>
              <button name="stage" value={s.id} disabled={disabled || pending || active} aria-current={active ? "step" : undefined}
                className={`rounded-lg px-3 py-1.5 text-sm ${active ? "bg-brand-600 font-semibold text-white"
                  : done ? "bg-brand-100 text-brand-700" : "bg-sand-100 text-ink-500 hover:text-ink-900"}
                  disabled:cursor-default`}>
                {s.name}
              </button>
            </li>
          );
        })}
      </ol>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function WonButton({ t, locale, id }: Common) {
  const [state, action, pending] = useActionState<ActionState, FormData>(markWon, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <Hidden locale={locale} id={id} />
      <Button disabled={pending}>{pending ? t.working : t.won}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function ReopenButton({ t, locale, id }: Common) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reopen, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <Hidden locale={locale} id={id} />
      <Button variant="secondary" disabled={pending}>{pending ? t.working : t.reopen}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function LostForm({ t, locale, id, reasons }: Common & { reasons: { id: number; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(markLost, {});
  if (!open) return <Button variant="secondary" type="button" onClick={() => setOpen(true)}>{t.lost}</Button>;
  return (
    <form action={action} className="flex w-72 flex-col gap-3 rounded-xl bg-sand-50 p-3 ring-1 ring-sand-200">
      <Hidden locale={locale} id={id} />
      <Field label={t.lostReason}>
        <select name="reason" className={inputClass} defaultValue="">
          <option value="">{t.noReason}</option>
          {reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </Field>
      <Field label={t.lostNote}><textarea name="note" rows={2} maxLength={1000} className={inputClass} /></Field>
      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? t.working : t.confirmLost}</Button>
        <Button variant="secondary" type="button" onClick={() => setOpen(false)}>{t.cancel}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
