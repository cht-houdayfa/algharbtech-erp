import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formLabels } from "@/i18n/move-labels";
import { invoiceCurrencies } from "@/lib/currency";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { warehouseOptions } from "@/lib/warehouses";
import { InvoiceForm } from "../../../invoices/new/invoice-form";
import { createPurchaseOrder } from "./actions";

export default async function NewPurchaseOrderPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases/orders/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.po.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DatedForm dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function DatedForm({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const session = odooConfigured() ? await requireSession(locale) : null;
  const [currencies, warehouses] = await Promise.all([
    invoiceCurrencies(locale, session?.key ?? null), warehouseOptions(locale, session?.key ?? null)]);
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const expected = new Date(now);
  expected.setUTCDate(expected.getUTCDate() + 7);
  const p = dict.po;
  // The vendor bill form, with the order's wording: supplier quote reference, expected arrival.
  const t = { ...formLabels(dict, "purchase"), lines: p.lines, sampleLine: p.sampleLine };
  const bill = { ...dict.bills, supplierRef: p.ref, supplierRefPlaceholder: p.refPlaceholder, deductionHint: p.hint };
  return (
    <InvoiceForm t={t} locale={locale} currencies={currencies} today={iso(now)} due={iso(expected)} action={createPurchaseOrder} bill={bill}
      labels={{ validate: p.saveConfirm, save: p.save, date: p.date, dueDate: p.expected, errors: p.errors }}
      warehouses={{ label: dict.warehouses.receiveAt, options: warehouses }} />
  );
}
