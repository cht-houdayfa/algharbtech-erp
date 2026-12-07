"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { confirmOrder, invoiceOrder, type ActionState } from "./actions";

type T = Dictionary["sales"];

export function OrderAction({ t, locale, id, kind }: { t: T; locale: Locale; id: number; kind: "confirm" | "invoice" }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(kind === "confirm" ? confirmOrder : invoiceOrder, {});
  const known = t.errors as Record<string, string>;
  const label = kind === "confirm" ? (pending ? t.confirming : t.confirm) : (pending ? t.creatingInvoice : t.createInvoice);
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button disabled={pending}>{label}</Button>
      {state.error && <p role="alert" className="max-w-xs text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
    </form>
  );
}
