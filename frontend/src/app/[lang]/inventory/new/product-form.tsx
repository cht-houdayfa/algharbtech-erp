"use client";

import { useActionState, useState } from "react";
import { BarcodeInput } from "@/components/barcode-scan";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { VAT_RATES } from "@/lib/format";
import { createProduct, type ProductFormState } from "./actions";

export function ProductForm({ t, scan, locale, shelves, defaultVat }: { t: Dictionary["stock"]; scan: Dictionary["scan"]; locale: Locale; shelves: string[]; defaultVat: number }) {
  const [state, action, pending] = useActionState<ProductFormState, FormData>(createProduct, {});
  const known = t.errors as Record<string, string>;
  const error = state.error ? (known[state.error] ?? `${t.errors.generic} ${state.error}`) : null;
  const number = { type: "number", min: 0, step: "any", dir: "ltr" as const, className: inputClass };
  const [tracking, setTracking] = useState<"none" | "lot" | "serial">("none");
  const [vat, setVat] = useState(defaultVat);
  const [useExpiry, setUseExpiry] = useState(false);
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <Card className="xl:col-span-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t.name}><input name="name" required maxLength={200} placeholder={t.namePlaceholder} className={inputClass} /></Field>
          </div>
          <Field label={t.code}><input name="code" maxLength={64} dir="ltr" className={inputClass} /></Field>
          <Field label={t.barcode}><BarcodeInput t={scan} name="barcode" /></Field>
          <Field label={vat ? t.price : t.columns.price}><input name="price" {...number} defaultValue={0} /></Field>
          <Field label={t.cost}><input name="cost" {...number} defaultValue={0} /></Field>
          <Field label={t.vat}>
            <select name="vat" value={vat} onChange={(e) => setVat(Number(e.target.value))} className={inputClass}>
              {VAT_RATES.map((r) => <option key={r} value={r}>{r === 0 ? t.exempt : `${r * 100}%`}</option>)}
            </select>
          </Field>
          <Field label={t.unit}>
            <select name="uom" className={inputClass}>
              <option value="unit">{t.units.unit}</option>
              <option value="kg">{t.units.kg}</option>
            </select>
          </Field>
          <Field label={t.shelf} help={t.shelfHelp}>
            <input name="shelf" list="shelves" maxLength={64} className={inputClass} />
            <datalist id="shelves">{shelves.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
        </div>
        <fieldset className="mt-6 grid gap-4 border-t border-sand-200 pt-5 sm:grid-cols-2">
          <legend className="sr-only">{t.lots.trackingLabel}</legend>
          <Field label={t.lots.trackingLabel} help={t.lots.trackingHelp}>
            <select name="tracking" value={tracking} onChange={(e) => setTracking(e.target.value as typeof tracking)} className={inputClass}>
              {(["none", "lot", "serial"] as const).map((k) => <option key={k} value={k}>{t.lots.tracking[k]}</option>)}
            </select>
          </Field>
          {tracking !== "none" && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="useExpiry" value="1" checked={useExpiry} onChange={(e) => setUseExpiry(e.target.checked)} />
              {t.lots.useExpiry}
            </label>
          )}
          {tracking !== "none" && useExpiry && (
            <>
              <Field label={t.lots.shelfLife} help={t.lots.shelfLifeHelp}><input name="expiryDays" {...number} step={1} defaultValue={90} /></Field>
              <Field label={t.lots.alertDays} help={t.lots.alertDaysHelp}><input name="alertDays" {...number} step={1} defaultValue={15} /></Field>
            </>
          )}
        </fieldset>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-4">
          <Field label={t.openingQty}><input name="qty" {...number} defaultValue={0} /></Field>
          {tracking !== "none" && (
            <Field label={tracking === "serial" ? t.lots.serial : t.lots.lot} help={t.lots.openingLotHelp}>
              <input name="lot" maxLength={64} dir="ltr" className={inputClass} />
            </Field>
          )}
          {tracking !== "none" && useExpiry && (
            <Field label={t.lots.expiry}><input name="lotExpiry" type="date" dir="ltr" className={inputClass} /></Field>
          )}
          <Field label={t.minQty} help={t.minHelp}><input name="minQty" {...number} defaultValue={0} /></Field>
          {error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p>}
          <Button disabled={pending}>{pending ? t.creating : t.create}</Button>
        </div>
      </Card>
    </form>
  );
}
