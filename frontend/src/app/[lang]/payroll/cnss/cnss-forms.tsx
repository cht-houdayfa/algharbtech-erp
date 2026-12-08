"use client";

import { useActionState, useState } from "react";
import { Button, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { ErrorText } from "../declaration-feedback";
import { generateCnss, reloadCnss, saveEntrant, uploadPreetabli, type DeclState } from "./actions";

type T = Dictionary["declarations"];
type Action = (prev: DeclState, form: FormData) => Promise<DeclState>;
const ACTIONS: Record<"generate" | "reload", Action> = { generate: generateCnss, reload: reloadCnss };

export function UploadForm({ t, locale }: { t: T; locale: Locale }) {
  const [name, setName] = useState("");
  const [state, action, pending] = useActionState<DeclState, FormData>(async (prev, form) => {
    const result = await uploadPreetabli(prev, form);
    setName(""); // the form is reset after the action
    return result;
  }, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-3 text-sm">
          <span className="rounded-xl bg-white px-3 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.cnss.choose}</span>
          <span className="text-ink-500"><bdi dir="ltr">{name || t.cnss.noFile}</bdi></span>
          <input type="file" name="file" accept=".txt,text/plain" className="sr-only" required
            onChange={(e) => setName(e.target.files?.[0]?.name ?? "")} />
        </label>
        <Button disabled={pending || !name}>{pending ? t.working : t.cnss.upload}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function CnssButton({ t, locale, id, kind, label, variant = "primary" }: {
  t: T; locale: Locale; id: number; kind: keyof typeof ACTIONS; label: string; variant?: "primary" | "secondary";
}) {
  const [state, action, pending] = useActionState<DeclState, FormData>(ACTIONS[kind], {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

/** Latin name and CIN of a new employee, inline in the lines table. */
export function EntrantForm({ t, locale, id, line, name, cin }: { t: T; locale: Locale; id: number; line: number; name: string; cin: string }) {
  const [state, action, pending] = useActionState<DeclState, FormData>(saveEntrant, {});
  const invalid = new Set(state.invalid ?? []);
  return (
    <form action={action} className="flex flex-col gap-1.5">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="line" value={line} />
      <div className="grid grid-cols-[minmax(12rem,1fr)_8rem_auto] items-center gap-2">
        <input name="cnss_name" dir="ltr" placeholder={t.cnss.latinName} aria-label={t.cnss.latinName}
          defaultValue={state.values?.cnss_name ?? name} aria-invalid={invalid.has("cnss_name")}
          className={`${inputClass} py-1.5 uppercase`} />
        <input name="cin" dir="ltr" placeholder={t.cnss.cin} aria-label={t.cnss.cin}
          defaultValue={state.values?.cin ?? cin} aria-invalid={invalid.has("cin")}
          className={`${inputClass} py-1.5 uppercase`} />
        <Button variant="secondary" disabled={pending} className="py-1.5">{pending ? t.working : t.save}</Button>
      </div>
      {invalid.has("cnss_name") && <p className="text-xs text-danger-700">{t.cnss.nameInvalid}</p>}
      {invalid.has("cin") && <p className="text-xs text-danger-700">{t.cnss.cinInvalid}</p>}
      <ErrorText t={t} error={state.error === "invalid" ? undefined : state.error} />
    </form>
  );
}
