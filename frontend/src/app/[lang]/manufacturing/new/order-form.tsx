"use client";

import { useActionState, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatMAD, formatQty } from "@/lib/format";
import type { BomRow } from "@/lib/mrp";
import { parseNumber } from "@/lib/mrp-query";
import { createProduction, type MrpFormState } from "../actions";
import { ErrorNote } from "../error-note";

/** A new manufacturing order: which bill of materials, how many, where, and any extra cost per unit. */
export function OrderForm({ t, locale, boms, warehouses, initialBom }: {
  t: Dictionary["mrp"]; locale: Locale; boms: BomRow[]; warehouses: { id: number; name: string }[]; initialBom: number;
}) {
  const [state, action, pending] = useActionState<MrpFormState, FormData>(createProduction, {});
  const v = state.values ?? {};
  const [bomId, setBomId] = useState(String(v.bom ?? initialBom));
  const [qty, setQty] = useState(v.qty ?? "");
  const [extra, setExtra] = useState(v.extra ?? "");
  const bom = boms.find((b) => String(b.id) === bomId);
  const n = parseNumber(qty) ?? 0;
  const unit = (bom?.unit_cost ?? 0) + (parseNumber(extra) ?? 0);
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <Card className="xl:col-span-2">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t.orderForm.bom}>
            <select name="bom" value={bomId} onChange={(e) => setBomId(e.target.value)} className={inputClass}>
              {boms.map((b) => <option key={b.id} value={b.id}>{b.product.name}{b.code ? ` · ${b.code}` : ""}</option>)}
            </select>
          </Field>
          <Field label={t.orderForm.quantity}>
            <input name="qty" inputMode="decimal" dir="ltr" required value={qty} onChange={(e) => setQty(e.target.value)} placeholder={bom ? String(bom.qty) : ""} className={inputClass} />
          </Field>
          {warehouses.length > 1 && (
            <Field label={t.orderForm.warehouse}>
              <select name="warehouse" defaultValue={v.warehouse ?? warehouses[0].id} className={inputClass}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
          )}
          <Field label={t.orderForm.extraCost} help={t.orderForm.extraHelp}>
            <input name="extra" inputMode="decimal" dir="ltr" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="0" className={inputClass} />
          </Field>
          <Field label={t.orderForm.origin}>
            <input name="origin" maxLength={64} defaultValue={v.origin ?? ""} placeholder={t.orderForm.originPlaceholder} className={inputClass} />
          </Field>
        </div>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-3 text-sm">
          {bom && (
            <>
              <p className="flex justify-between"><span className="text-ink-500">{t.makes}</span><span>{formatQty(bom.qty, locale)} {bom.uom} · {bom.components} {t.components.toLowerCase()}</span></p>
              <p className="flex justify-between"><span className="text-ink-500">{t.detail.estimatedUnit}</span><span className="tabular-nums">{formatMAD(unit, locale)}</span></p>
              <p className="flex justify-between font-semibold"><span>{t.detail.estimated}</span><span className="tabular-nums">{formatMAD(unit * n, locale)}</span></p>
            </>
          )}
          <ErrorNote t={t} error={state.error} />
          <Button disabled={pending}>{pending ? t.orderForm.working : t.orderForm.create}</Button>
        </div>
      </Card>
    </form>
  );
}
