import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { invoiceCurrencies } from "@/lib/currency";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { warehouseOptions } from "@/lib/warehouses";
import { InvoiceForm } from "../../invoices/new/invoice-form";
import { createQuote } from "./actions";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function NewQuotePage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="sales" path="/sales/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.sales.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DatedForm dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function DatedForm({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const sp = await searchParams;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  // A quotation made from an opportunity: its company is prefilled and the quotation is tied back to it.
  const opportunity = /^\d{1,9}$/.test(str(sp.opportunity, 9)) ? str(sp.opportunity, 9) : "";
  const session = odooConfigured() ? await requireSession(locale) : null;
  const [currencies, warehouses] = await Promise.all([
    invoiceCurrencies(locale, session?.key ?? null), warehouseOptions(locale, session?.key ?? null)]);
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const validity = new Date(now);
  validity.setUTCDate(validity.getUTCDate() + 30);
  const s = dict.sales;
  return (
    <InvoiceForm t={dict.invoice} locale={locale} currencies={currencies} today={iso(now)} due={iso(validity)} action={createQuote}
      labels={{ validate: s.saveConfirm, save: s.save, date: s.date, dueDate: s.validity, errors: s.errors }}
      initial={{ customer: str(sp.customer, 200), ice: /^\d{15}$/.test(str(sp.ice, 15)) ? str(sp.ice, 15) : "" }}
      hidden={opportunity ? { opportunity } : undefined} warehouses={{ label: dict.warehouses.deliverFrom, options: warehouses }} />
  );
}
