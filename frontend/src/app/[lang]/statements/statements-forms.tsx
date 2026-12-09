"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { prepareStatements, type StatementsState } from "./actions";

type T = Dictionary["statements"];

function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function DoneBanner({ t }: { t: T }) {
  const done = useSearchParams().get("done");
  if (done !== "computed") return null;
  return <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{t.computedDone}</p>;
}

/** Closing date picker, or a single "compute again" button when one closing is given. */
export function PrepareForm({ t, locale, closings, selected, label, variant = "primary" }: {
  t: T; locale: Locale; closings: { value: string; label: string }[]; selected: string; label: string; variant?: "primary" | "secondary";
}) {
  const [state, action, pending] = useActionState<StatementsState, FormData>(prepareStatements, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="lang" value={locale} />
      <div className="flex flex-wrap items-end gap-2">
        {closings.length > 1 ? (
          <Field label={t.closing}>
            <select name="date_to" defaultValue={selected} className={`${inputClass} min-w-56`}>
              {closings.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
        ) : <input type="hidden" name="date_to" value={selected} />}
        <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      </div>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}
