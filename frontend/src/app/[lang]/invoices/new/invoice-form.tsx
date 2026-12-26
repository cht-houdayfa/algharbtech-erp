"use client";

import { useActionState, useState } from "react";
import { Button, Card, Field, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { localeMeta } from "@/i18n/config";
import { toMAD } from "@/lib/currency-query";
import { formatDate, formatMAD, formatMoney, formatRate, VAT_RATES } from "@/lib/format";
import { createInvoice, type InvoiceFormState } from "./actions";
import { ProductInput } from "./product-input";

type FormAction = (state: InvoiceFormState, form: FormData) => Promise<InvoiceFormState>;
/** Labels a quotation form uses instead of the invoice ones. */
export type FormLabels = { validate: string; save: string; date: string; dueDate: string; errors?: Record<string, string> };

type Nature = "goods" | "services" | "assets";
type Line = { id: number; description: string; qty: number; price: number; vat: number; nature: Nature; productId?: number; assetCategory?: number };
/** Fixed asset categories offered on vendor bill lines (algharb_assets_ma). */
export type BillAssetCategory = { id: number; name: string; passenger_car: boolean };

/** The listed rate closest to a product's VAT (products may carry other rates). */
const nearestRate = (vat: number) => VAT_RATES.reduce((best, r) => (Math.abs(r - vat) < Math.abs(best - vat) ? r : best), VAT_RATES[0]);

/** Countries of customers abroad offered with a foreign currency (export invoices need no ICE). */
const ABROAD = ["FR", "ES", "BE", "DE", "IT", "NL", "PT", "GB", "CH", "US", "CA", "AE", "SA", "QA", "SN", "CI", "MR", "TN", "DZ", "CN", "TR"];

export type InvoiceCurrency = { code: string; rate: number | null; date: string | false };

/** Customer invoice and quotation form; with `bill` labels it becomes the vendor bill form. */
export function InvoiceForm({ t, locale, today, due, action: submit = createInvoice, labels, bill, initial, hidden, currencies, assetCategories, warehouses }: {
  t: Dictionary["invoice"]; locale: Locale; today: string; due: string; action?: FormAction; labels?: FormLabels;
  bill?: Dictionary["bills"];
  /** Prefilled customer (e.g. a quotation made from an opportunity) and extra hidden fields sent with the form. */
  initial?: { customer?: string; ice?: string }; hidden?: Record<string, string>;
  /** Foreign currencies a customer invoice may be issued in, with their latest Bank Al-Maghrib rate. */
  currencies?: InvoiceCurrency[];
  assetCategories?: BillAssetCategory[];
  /** Orders: the warehouse that delivers or receives the goods, shown when the company has several. */
  warehouses?: { label: string; options: { id: number; name: string }[] };
}) {
  const [currency, setCurrency] = useState("MAD");
  const [country, setCountry] = useState("");
  const fx = currencies?.find((c) => c.code === currency);
  const regions = new Intl.DisplayNames([localeMeta[locale].intl], { type: "region" });
  const [ice, setIce] = useState(initial?.ice ?? "");
  const [lines, setLines] = useState<Line[]>([{ id: 1, description: "", qty: 1, price: 0, vat: 0.2, nature: "goods" }]);
  const iceInvalid = ice.length > 0 && !/^\d{15}$/.test(ice);

  const update = (id: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const subtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const vat = lines.reduce((s, l) => s + l.qty * l.price * l.vat, 0);
  const money = (n: number) => formatMoney(n, currency, locale);
  const [state, action, pending] = useActionState<InvoiceFormState, FormData>(submit, {});
  const knownErrors = { ...(t.errors as Record<string, string>), ...labels?.errors };
  const errorText = state.error ? (knownErrors[state.error] ?? `${knownErrors.generic} ${state.error}`) : null;

  return (
    <form className="grid gap-6 xl:grid-cols-3" action={action}>
      <input type="hidden" name="lang" value={locale} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.customer}><input name="customer" required className={inputClass} placeholder={t.customerPlaceholder} defaultValue={initial?.customer} /></Field>
            <Field label={t.ice} error={iceInvalid ? t.iceInvalid : undefined}>
              <input name="ice" className={inputClass} dir="ltr" inputMode="numeric" placeholder={t.icePlaceholder} value={ice}
                aria-invalid={iceInvalid} onChange={(e) => setIce(e.target.value.trim())} />
            </Field>
            <Field label={labels?.date ?? t.date}><input name="date" type="date" className={inputClass} defaultValue={today} /></Field>
            <Field label={labels?.dueDate ?? t.dueDate}><input name="dueDate" type="date" className={inputClass} defaultValue={due} /></Field>
            {currencies && currencies.length > 0 && (
              <Field label={t.currency}>
                <select name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                  <option value="MAD">MAD</option>
                  {currencies.map((c) => <option key={c.code} value={c.code} disabled={!c.rate}>{c.code}</option>)}
                </select>
              </Field>
            )}
            {currency !== "MAD" && (
              <Field label={t.country}>
                <select name="country" value={country} onChange={(e) => setCountry(e.target.value)} className={inputClass}>
                  <option value="">{regions.of("MA")}</option>
                  {ABROAD.map((c) => <option key={c} value={c}>{regions.of(c)}</option>)}
                </select>
              </Field>
            )}
            {warehouses && warehouses.options.length > 1 && (
              <Field label={warehouses.label}>
                <select name="warehouse" defaultValue={warehouses.options[0].id} className={inputClass}>
                  {warehouses.options.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </Field>
            )}
            {bill && (
              <Field label={bill.supplierRef}>
                <input name="ref" maxLength={64} className={inputClass} dir="ltr" placeholder={bill.supplierRefPlaceholder} />
              </Field>
            )}
          </div>
          {bill && <p className="mt-3 text-xs text-ink-500">{bill.deductionHint}</p>}
          {fx?.rate && (
            <p className="mt-3 rounded-xl bg-sand-100 px-3 py-2 text-xs text-ink-700">
              <span dir="ltr">1 {fx.code} = {formatRate(fx.rate, locale)} MAD</span>
              {fx.date && ` · ${t.rateOf.replace("{date}", formatDate(fx.date, locale))}`}
              {country && <span className="block text-ink-500">{t.abroadNoIce}</span>}
            </p>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 font-semibold">{t.lines}</h2>
          <div className="flex flex-col gap-3">
            {lines.map((l) => (
              <div key={l.id} className={`grid grid-cols-2 items-end gap-3 border-b border-sand-100 pb-3 ${bill ? "sm:grid-cols-[0.7fr_1fr_1.1fr_0.9fr_1.1fr_auto]" : "sm:grid-cols-[2fr_0.7fr_1fr_0.9fr_1fr_auto]"}`}>
                <div className={bill ? "col-span-full" : "col-span-full sm:col-span-1"}><Field label={t.description}>
                  <ProductInput t={t} locale={locale} usage={bill ? "purchase" : "sale"} value={l.description} linked={Boolean(l.productId)}
                    onText={(description) => update(l.id, { description, productId: undefined })}
                    onPick={(p) => update(l.id, {
                      description: p.name, productId: p.id, price: p.price, nature: p.nature,
                      ...(p.vat === null ? {} : { vat: nearestRate(p.vat) }),
                    })} />
                </Field></div>
                <Field label={t.qty}>
                  <input type="number" min={0} className={inputClass} value={l.qty} onChange={(e) => update(l.id, { qty: Number(e.target.value) })} />
                </Field>
                <Field label={t.unitPrice}>
                  <input type="number" min={0} step="0.01" className={inputClass} value={l.price} onFocus={(e) => e.target.select()} onChange={(e) => update(l.id, { price: Number(e.target.value) })} />
                </Field>
                {bill && (
                  <Field label={bill.nature}>
                    <select className={inputClass} value={l.nature} onChange={(e) => {
                      const nature = e.target.value as Nature;
                      update(l.id, { nature, assetCategory: nature === "assets" ? (l.assetCategory ?? assetCategories?.[0]?.id) : undefined });
                    }}>
                      <option value="goods">{bill.goods}</option>
                      <option value="services">{bill.services}</option>
                      {assetCategories && assetCategories.length > 0 && <option value="assets">{bill.assets}</option>}
                    </select>
                  </Field>
                )}
                <Field label={t.vat}>
                  <select className={inputClass} value={l.vat} onChange={(e) => update(l.id, { vat: Number(e.target.value) })}>
                    {VAT_RATES.map((r) => <option key={r} value={r}>{r === 0 ? t.exempt : `${r * 100}%`}</option>)}
                  </select>
                </Field>
                <div className="flex flex-col gap-1.5 text-sm">
                  <span className="font-medium text-ink-700">{t.lineTotal}</span>
                  <span className="py-2.5 font-semibold tabular-nums">{money(l.qty * l.price)}</span>
                </div>
                <Button type="button" variant="ghost" aria-label={t.remove} onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}>✕</Button>
                {bill && l.nature === "assets" && assetCategories && (
                  <div className="col-span-full flex flex-wrap items-end gap-3 rounded-xl bg-sand-50 p-3">
                    <Field label={bill.assetCategory}>
                      <select className={`${inputClass} min-w-64`} value={l.assetCategory ?? ""} onChange={(e) => {
                        const id = Number(e.target.value);
                        update(l.id, { assetCategory: id, ...(assetCategories.find((c) => c.id === id)?.passenger_car ? { vat: 0 } : {}) });
                      }}>
                        {assetCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </Field>
                    <p className="max-w-md text-xs text-ink-500">
                      {assetCategories.find((c) => c.id === l.assetCategory)?.passenger_car ? bill.carHint : bill.assetHint}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" className="mt-4"
            onClick={() => setLines((ls) => [...ls, { id: Math.max(0, ...ls.map((x) => x.id)) + 1, description: "", qty: 1, price: 0, vat: 0.2, nature: "goods" }])}>
            + {t.addLine}
          </Button>
        </Card>
      </div>

      <Card className="h-fit">
        <dl className="flex flex-col gap-3 text-sm">
          <div className="flex justify-between"><dt className="text-ink-500">{t.subtotal}</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-ink-500">{t.vatTotal}</dt><dd className="tabular-nums">{money(vat)}</dd></div>
          <div className="flex justify-between border-t border-sand-200 pt-3 text-base font-bold"><dt>{t.grandTotal}</dt><dd className="tabular-nums">{money(subtotal + vat)}</dd></div>
          {fx?.rate && (
            <div className="flex justify-between text-xs text-ink-500"><dt>{t.inMadShort}</dt><dd className="tabular-nums">{formatMAD(toMAD(subtotal + vat, fx.rate), locale)}</dd></div>
          )}
        </dl>
        <div className="mt-6 flex flex-col gap-2">
          {errorText && <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{errorText}</p>}
          <Button type="submit" name="intent" value="post" disabled={iceInvalid || pending}>{pending ? t.saving : (labels?.validate ?? t.validate)}</Button>
          <Button type="submit" name="intent" value="draft" variant="secondary" disabled={iceInvalid || pending}>{labels?.save ?? t.save}</Button>
        </div>
      </Card>
    </form>
  );
}
