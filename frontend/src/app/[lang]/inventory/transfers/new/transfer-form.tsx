"use client";

import { useActionState, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { ProductInput } from "../../../invoices/new/product-input";
import { createTransfer, type TransferFormState } from "./actions";

type Line = { id: number; description: string; productId?: number; qty: string };

/** A transfer of stock from one warehouse to another: products picked from the catalogue. */
export function TransferForm({ t, invoice, locale, warehouses }: {
  t: Dictionary["warehouses"]; invoice: Dictionary["invoice"]; locale: Locale; warehouses: { id: number; name: string }[];
}) {
  const [state, action, pending] = useActionState<TransferFormState, FormData>(createTransfer, {});
  const [lines, setLines] = useState<Line[]>([{ id: 1, description: "", qty: "" }]);
  const update = (id: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const known = t.errors as Record<string, string>;
  if (warehouses.length < 2) return <Card><p className="text-sm text-ink-500">{t.needTwo}</p></Card>;
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <Card className="xl:col-span-2">
        <h2 className="mb-4 font-semibold">{t.lines}</h2>
        <div className="flex flex-col gap-3">
          {lines.map((l) => (
            <div key={l.id} className="grid grid-cols-[1fr_8rem_auto] items-end gap-3 border-b border-sand-100 pb-3">
              <Field label={t.product}>
                <ProductInput t={invoice} locale={locale} usage="sale" value={l.description} linked={Boolean(l.productId)}
                  onText={(description) => update(l.id, { description, productId: undefined })}
                  onPick={(p) => update(l.id, { description: p.name, productId: p.id })} />
              </Field>
              <Field label={t.qty}>
                <input inputMode="decimal" dir="ltr" value={l.qty} onChange={(e) => update(l.id, { qty: e.target.value })} className={inputClass} />
              </Field>
              {lines.length > 1 ? (
                <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} className="pb-3 text-sm text-danger-700 hover:underline">{t.remove}</button>
              ) : <span />}
            </div>
          ))}
          <div>
            <button type="button" onClick={() => setLines((ls) => [...ls, { id: Math.max(...ls.map((x) => x.id)) + 1, description: "", qty: "" }])}
              className="text-sm font-semibold text-brand-700 hover:underline">{t.addLine}</button>
          </div>
        </div>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-4">
          <Field label={t.from}>
            <select name="from" defaultValue={warehouses[0].id} className={inputClass}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label={t.to}>
            <select name="to" defaultValue={warehouses[1].id} className={inputClass}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label={t.note}><input name="note" maxLength={100} placeholder={t.notePlaceholder} className={inputClass} /></Field>
          <p className="text-xs text-ink-500">{t.transferHelp}</p>
          {state.error && (
            <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>
          )}
          <Button disabled={pending}>{pending ? t.working : t.createTransfer}</Button>
        </div>
      </Card>
    </form>
  );
}
