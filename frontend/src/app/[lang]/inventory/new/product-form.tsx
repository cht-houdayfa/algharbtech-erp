"use client";

import { useActionState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { VAT_RATES } from "@/lib/format";
import { createProduct, type ProductFormState } from "./actions";

export function ProductForm({ t, locale }: { t: Dictionary["stock"]; locale: Locale }) {
  const [state, action, pending] = useActionState<ProductFormState, FormData>(createProduct, {});
  const known = t.errors as Record<string, string>;
  const error = state.error ? (known[state.error] ?? `${t.errors.generic} ${state.error}`) : null;
  const number = { type: "number", min: 0, step: "any", dir: "ltr" as const, className: inputClass };
  return (
    <form action={action} className="grid gap-6 xl:grid-cols-3">
      <input type="hidden" name="lang" value={locale} />
      <Card className="xl:col-span-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t.name}><input name="name" required maxLength={200} placeholder={t.namePlaceholder} className={inputClass} /></Field>
          </div>
          <Field label={t.code}><input name="code" maxLength={64} dir="ltr" className={inputClass} /></Field>
          <Field label={t.barcode}><input name="barcode" maxLength={64} dir="ltr" inputMode="numeric" className={inputClass} /></Field>
          <Field label={t.price}><input name="price" {...number} defaultValue={0} /></Field>
          <Field label={t.cost}><input name="cost" {...number} defaultValue={0} /></Field>
          <Field label={t.vat}>
            <select name="vat" defaultValue={0.2} className={inputClass}>
              {VAT_RATES.map((r) => <option key={r} value={r}>{r === 0 ? t.exempt : `${r * 100}%`}</option>)}
            </select>
          </Field>
        </div>
      </Card>
      <Card className="h-fit">
        <div className="flex flex-col gap-4">
          <Field label={t.openingQty}><input name="qty" {...number} defaultValue={0} /></Field>
          <Field label={t.minQty} help={t.minHelp}><input name="minQty" {...number} defaultValue={0} /></Field>
          {error && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error}</p>}
          <Button disabled={pending}>{pending ? t.creating : t.create}</Button>
        </div>
      </Card>
    </form>
  );
}
