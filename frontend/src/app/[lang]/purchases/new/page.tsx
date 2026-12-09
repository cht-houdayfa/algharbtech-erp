import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formLabels } from "@/i18n/move-labels";
import { getAssetCategories } from "@/lib/assets";
import { invoiceCurrencies } from "@/lib/currency";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { InvoiceForm } from "../../invoices/new/invoice-form";
import { createBill } from "./actions";

export default async function NewBillPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.bills.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DatedForm dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function DatedForm({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const session = odooConfigured() ? await requireSession(locale) : null;
  const [currencies, categories] = await Promise.all([
    invoiceCurrencies(locale, session?.key ?? null), getAssetCategories(locale, session?.key ?? null),
  ]);
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const due = new Date(now);
  due.setUTCDate(due.getUTCDate() + 30);
  return (
    <InvoiceForm t={formLabels(dict, "purchase")} locale={locale} currencies={currencies} today={iso(now)} due={iso(due)}
      action={createBill} bill={dict.bills}
      assetCategories={categories.map((c) => ({ id: c.id, name: c.name, passenger_car: c.passenger_car }))} />
  );
}
