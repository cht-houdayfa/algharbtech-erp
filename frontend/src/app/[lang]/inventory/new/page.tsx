import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { ProductForm } from "./product-form";

export default async function NewProductPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.stock.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <SignedInForm t={dict.stock} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function SignedInForm({ t, locale }: { t: Dictionary["stock"]; locale: Locale }) {
  await connection();
  if (odooConfigured()) await requireSession(locale);
  return <ProductForm t={t} locale={locale} />;
}
