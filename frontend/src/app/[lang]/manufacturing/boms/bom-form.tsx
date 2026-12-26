"use client";

import { useActionState, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { parseNumber } from "@/lib/mrp-query";
import { ProductInput } from "../../invoices/new/product-input";
import { saveBom, type MrpFormState } from "../actions";
import { ErrorNote } from "../error-note";

type Line = { id: number; description: string; productId?: number; qty: string; cost: number };
export type BomFormInitial = {
  id?: number; product?: { id: number; name: string }; quantity: number; code: string;
  lines: { product: { id: number; name: string }; qty: number; unit_cost: number }[];
};

/** A bill of materials: the product made, the quantity the components make, and the components. */
export function BomForm({ t, invoice, locale, initial }: { t: Dictionary["mrp"]; invoice: Dictionary["invoice"]; locale: Locale; initial: BomFormInitial }) {
  const f = t.bomForm;
  const [state, action, pending] = useActionState<MrpFormState, FormData>(saveBom, {});
  const v = state.values ?? {};
  const [product, setProduct] = useState<{ text: string; id?: number }>({ text: initial.product?.name ?? "", id: initial.product?.id });
  const [quantity, setQuantity] = useState(v.quantity ?? String(initial.quantity || 1));
  const [lines, setLines] = useState<Line[]>(initial.lines.length
    ? initial.lines.map((l, i) => ({ id: i + 1, description: l.product.name, productId: l.product.id, qty: String(l.qty), cost: l.unit_cost }))
    : [{ id: 1, description: "", qty: "", cost: 0 }]);
  const update = (id: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + (l.productId ? (parseNumber(l.qty) ?? 0) * l.cost : 0), 0);
  const per = parseNumber(quantity) || 1;
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="product" value={product.id ?? ""} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <Card className="xl:col-span-2">
        <div className="mb-5 grid gap-4 md:grid-cols-[1fr_9rem_12rem]">
          <Field label={f.product}>
            <ProductInput t={invoice} locale={locale} usage="purchase" value={product.text} linked={Boolean(product.id)}
              onText={(text) => setProduct({ text })} onPick={(p) => setProduct({ text: p.name, id: p.id })} />
          </Field>
          <Field label={f.quantity}>
            <input name="quantity" inputMode="decimal" dir="ltr" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={inputClass} />
          </Field>
          <Field label={f.code}><input name="code" maxLength={64} dir="ltr" defaultValue={v.code ?? initial.code} className={inputClass} /></Field>
        </div>
        <p className="mb-4 text-xs text-ink-500">{f.quantityHelp}</p>
        <h2 className="mb-3 font-semibold">{f.lines}</h2>
        <div className="flex flex-col gap-3">
          {lines.map((l) => (
            <div key={l.id} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1fr_7rem_7rem_auto] items-end gap-3 border-b border-sand-100 pb-3">
              <div className="col-span-full sm:col-span-1"><Field label={t.component}>
                <ProductInput t={invoice} locale={locale} usage="purchase" value={l.description} linked={Boolean(l.productId)}
                  onText={(description) => update(l.id, { description, productId: undefined, cost: 0 })}
                  onPick={(p) => update(l.id, { description: p.name, productId: p.id, cost: p.price })} />
              </Field></div>
              <Field label={t.componentQty}>
                <input inputMode="decimal" dir="ltr" value={l.qty} onChange={(e) => update(l.id, { qty: e.target.value })} className={inputClass} />
              </Field>
              <p className="pb-3 text-end text-sm tabular-nums text-ink-500">{l.productId ? formatMAD((parseNumber(l.qty) ?? 0) * l.cost, locale) : "—"}</p>
              {lines.length > 1 ? (
                <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} className="pb-3 text-sm text-danger-700 hover:underline">{f.remove}</button>
              ) : <span />}
            </div>
          ))}
          <div>
            <button type="button" onClick={() => setLines((ls) => [...ls, { id: Math.max(...ls.map((x) => x.id)) + 1, description: "", qty: "", cost: 0 }])}
              className="text-sm font-semibold text-brand-700 hover:underline">{f.addLine}</button>
          </div>
        </div>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-3 text-sm">
          <p className="flex justify-between"><span className="text-ink-500">{t.totalCost}</span><span className="tabular-nums">{formatMAD(total, locale)}</span></p>
          <p className="flex justify-between font-semibold"><span>{t.unitCost}</span><span className="tabular-nums">{formatMAD(total / per, locale)}</span></p>
          <p className="text-xs text-ink-500">{f.help}</p>
          <ErrorNote t={t} error={state.error} />
          <Button disabled={pending}>{pending ? f.working : f.save}</Button>
        </div>
      </Card>
    </form>
  );
}
