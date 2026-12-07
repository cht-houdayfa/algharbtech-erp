"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { confirmOrder, deliverOrder, invoiceOrder, type ActionState } from "./actions";

type T = Dictionary["sales"];

const ACTIONS = { confirm: confirmOrder, invoice: invoiceOrder, deliver: deliverOrder };

export function OrderAction({ t, locale, id, kind, variant }: {
  t: T; locale: Locale; id: number; kind: keyof typeof ACTIONS; variant?: "primary" | "secondary";
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(ACTIONS[kind], {});
  const known = t.errors as Record<string, string>;
  const label = {
    confirm: pending ? t.confirming : t.confirm,
    invoice: pending ? t.creatingInvoice : t.createInvoice,
    deliver: pending ? t.delivering : t.deliver,
  }[kind];
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Button variant={variant} disabled={pending}>{label}</Button>
      {state.error && <p role="alert" className="max-w-xs text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
    </form>
  );
}
