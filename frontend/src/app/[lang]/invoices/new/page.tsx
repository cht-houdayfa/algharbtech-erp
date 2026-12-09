import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { invoiceCurrencies } from "@/lib/currency";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { InvoiceForm } from "./invoice-form";

export default async function NewInvoicePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="invoices" path="/invoices/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.invoice.title}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DatedForm t={dict.invoice} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function DatedForm({ t, locale }: { t: Dictionary["invoice"]; locale: Locale }) {
  await connection();
  const session = odooConfigured() ? await requireSession(locale) : null;
  const currencies = await invoiceCurrencies(locale, session?.key ?? null);
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const due = new Date(now);
  due.setUTCDate(due.getUTCDate() + 30);
  return <InvoiceForm t={t} locale={locale} today={iso(now)} due={iso(due)} currencies={currencies} />;
}
