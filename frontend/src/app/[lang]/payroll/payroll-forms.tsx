"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { bookMonth, generateMonth, resetSlip, validateMonth, validateSlip, type PayrollState } from "./actions";

type T = Dictionary["payroll"];
type Action = (prev: PayrollState, form: FormData) => Promise<PayrollState>;
const ACTIONS: Record<string, Action> = { generate: generateMonth, validate: validateMonth, book: bookMonth, validateSlip, resetSlip };

export function ErrorText({ t, error }: { t: T; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

export function ActionButton({ t, locale, kind, label, period, id, variant = "primary", confirm }: {
  t: T; locale: Locale; kind: keyof typeof ACTIONS; label: string; period?: string; id?: number;
  variant?: "primary" | "secondary"; confirm?: string;
}) {
  const [state, action, pending] = useActionState<PayrollState, FormData>(ACTIONS[kind], {});
  return (
    <form action={action} className="flex flex-col gap-2" onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <input type="hidden" name="lang" value={locale} />
      {period && <input type="hidden" name="period" value={period} />}
      {id !== undefined && <input type="hidden" name="id" value={id} />}
      <Button variant={variant} disabled={pending}>{pending ? t.working : label}</Button>
      <ErrorText t={t} error={state.error} />
    </form>
  );
}

export function DoneBanner({ t }: { t: T }) {
  const params = useSearchParams();
  const done = params.get("done");
  const texts = t.done as Record<string, string>;
  if (!done || !texts[done]) return null;
  return (
    <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">
      {texts[done].replace("{n}", params.get("n") ?? "")}
    </p>
  );
}
