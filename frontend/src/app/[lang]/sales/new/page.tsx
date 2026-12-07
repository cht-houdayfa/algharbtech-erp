import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { InvoiceForm } from "../../invoices/new/invoice-form";
import { createQuote } from "./actions";

export default async function NewQuotePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="sales" path="/sales/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.sales.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DatedForm dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function DatedForm({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  if (odooConfigured()) await requireSession(locale);
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const validity = new Date(now);
  validity.setUTCDate(validity.getUTCDate() + 30);
  const s = dict.sales;
  return (
    <InvoiceForm t={dict.invoice} locale={locale} today={iso(now)} due={iso(validity)} action={createQuote}
      labels={{ validate: s.saveConfirm, save: s.save, date: s.date, dueDate: s.validity, errors: s.errors }} />
  );
}
