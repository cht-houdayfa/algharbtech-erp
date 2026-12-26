"use client";

import { useActionState, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { DebtDetail } from "@/lib/debts";
import { payDebt, type PayState } from "./actions";

/** Takes all or part of a debt, in cash or by card, at one of the open tills. */
export function PayForm({ t, pos, locale, customer, balance, tills }: {
  t: Dictionary["debts"]; pos: Dictionary["pos"]; locale: Locale; customer: number; balance: number; tills: DebtDetail["tills"];
}) {
  const [state, action, pending] = useActionState<PayState, FormData>(payDebt, {});
  const [amount, setAmount] = useState("");
  const known = pos.errors as Record<string, string>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="customer" value={customer} />
      <Field label={t.amount}>
        <span className="flex gap-2">
          <input name="amount" inputMode="decimal" dir="ltr" required value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
          <button type="button" onClick={() => setAmount(String(balance))} className="whitespace-nowrap rounded-xl px-3 text-xs font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.all}</button>
        </span>
      </Field>
      <Field label={t.how}>
        <select name="till" className={inputClass}>
          {tills.flatMap((s) => s.methods.map((m) => (
            <option key={`${s.id}:${m.id}`} value={`${s.id}:${m.id}`}>{m.type === "cash" ? pos.cash : m.name}{tills.length > 1 ? ` · ${s.register}` : ""}</option>
          )))}
        </select>
      </Field>
      {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${pos.errors.generic} ${state.error}`}</p>}
      <Button disabled={pending}>{pending ? pos.working : t.pay}</Button>
    </form>
  );
}
