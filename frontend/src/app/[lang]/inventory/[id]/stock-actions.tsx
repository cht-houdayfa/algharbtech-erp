"use client";

import { useActionState } from "react";
import { BarcodeInput } from "@/components/barcode-scan";
import { Button, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { adjustQuantity, countLot, setMinimum, updateDetails, type StockActionState } from "./actions";

import type { StockDetail } from "@/lib/stock";

type T = Dictionary["stock"];
type Props = { t: T; locale: Locale; id: number; name: string; value: number; warehouses?: { id: number; name: string }[]; warehouseLabel?: string };

/** The warehouse the count or minimum is for, when the company has several. */
function WarehouseSelect({ warehouses, label }: { warehouses?: { id: number; name: string }[]; label?: string }) {
  if (!warehouses || warehouses.length < 2) return null;
  return (
    <Field label={label ?? ""}>
      <select name="warehouse" defaultValue={warehouses[0].id} className={inputClass}>
        {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
    </Field>
  );
}

function QtyForm({ t, locale, id, name, value, action: submit, field, label, button, busy, help, warehouses, warehouseLabel }: Props & {
  action: (s: StockActionState, f: FormData) => Promise<StockActionState>;
  field: string; label: string; button: string; busy: string; help?: string;
}) {
  const [state, action, pending] = useActionState<StockActionState, FormData>(submit, {});
  const known = t.errors as Record<string, string>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="name" value={name} />
      <WarehouseSelect warehouses={warehouses} label={warehouseLabel} />
      <Field label={label} help={help}>
        <input name={field} type="number" min={0} step="any" required defaultValue={value} dir="ltr" className={inputClass} />
      </Field>
      <Button disabled={pending}>{pending ? busy : button}</Button>
      {state.error && (
        <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">
          {known[state.error] ?? `${t.errors.generic} ${state.error}`}
        </p>
      )}
    </form>
  );
}

export function AdjustForm(props: Props) {
  const { t } = props;
  return <QtyForm {...props} action={adjustQuantity} field="qty" label={t.countedQty} button={t.adjust} busy={t.adjusting} />;
}

/** Counted quantity of one lot or serial number (a new one is created, with its expiry date). */
export function LotCountForm({ t, locale, id, name, useExpiry, serial, warehouses, warehouseLabel }: {
  t: T; locale: Locale; id: number; name: string; useExpiry: boolean; serial: boolean; warehouses?: { id: number; name: string }[]; warehouseLabel?: string;
}) {
  const [state, action, pending] = useActionState<StockActionState, FormData>(countLot, {});
  const known = t.errors as Record<string, string>;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="name" value={name} />
      <WarehouseSelect warehouses={warehouses} label={warehouseLabel} />
      <Field label={serial ? t.lots.serial : t.lots.lot}><input name="lot" required maxLength={64} dir="ltr" className={inputClass} /></Field>
      <Field label={t.countedQty}><input name="qty" type="number" min={0} max={serial ? 1 : undefined} step="any" required defaultValue={serial ? 1 : 0} dir="ltr" className={inputClass} /></Field>
      {useExpiry && <Field label={t.lots.expiry} help={t.lots.expiryHelp}><input name="expiry" type="date" dir="ltr" className={inputClass} /></Field>}
      <Button disabled={pending}>{pending ? t.adjusting : t.adjust}</Button>
      {state.error && (
        <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">
          {known[state.error] ?? `${t.errors.generic} ${state.error}`}
        </p>
      )}
    </form>
  );
}

export function MinimumForm(props: Props) {
  const { t } = props;
  return <QtyForm {...props} action={setMinimum} field="minQty" label={t.minQty} button={t.saveMin} busy={t.adjusting} help={t.minHelp} />;
}

/** Name, barcode, prices and till category of a product. */
export function DetailsForm({ t, scan, locale, product, shelves }: { t: T; scan: Dictionary["scan"]; locale: Locale; product: StockDetail; shelves: string[] }) {
  const [state, action, pending] = useActionState<StockActionState, FormData>(updateDetails, {});
  const known = t.errors as Record<string, string>;
  const number = { type: "number", min: 0, step: "any", dir: "ltr" as const, className: inputClass, required: true };
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="id" value={product.id} />
      <Field label={t.name}><input name="name" required maxLength={200} defaultValue={product.name} className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={product.taxes.some(Boolean) ? t.price : t.columns.price}><input name="price" {...number} defaultValue={product.price} /></Field>
        <Field label={t.cost}><input name="cost" {...number} defaultValue={product.cost} /></Field>
      </div>
      <Field label={t.barcode}><BarcodeInput t={scan} name="barcode" defaultValue={product.barcode} /></Field>
      {product.shelf !== undefined && (
        <Field label={t.shelf}>
          <input name="shelf" list="shelves" maxLength={64} defaultValue={product.shelf} className={inputClass} />
          <datalist id="shelves">{shelves.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
      )}
      <Button variant="secondary" disabled={pending}>{pending ? t.adjusting : t.saveDetails}</Button>
      {state.error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[state.error] ?? `${t.errors.generic} ${state.error}`}</p>}
    </form>
  );
}
