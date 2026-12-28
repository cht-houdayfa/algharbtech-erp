import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { isGroceryEdition } from "@/lib/edition";
import { requireSession } from "@/lib/session";
import { listShelves } from "@/lib/stock";
import { ProductForm } from "./product-form";

export default async function NewProductPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.stock.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <SignedInForm t={dict.stock} scan={dict.scan} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function SignedInForm({ t, scan, locale }: { t: Dictionary["stock"]; scan: Dictionary["scan"]; locale: Locale }) {
  await connection();
  const session = odooConfigured() ? await requireSession(locale) : null;
  // A grocer below the VAT threshold sells without VAT: exempt unless they choose a rate.
  return <ProductForm t={t} scan={scan} locale={locale} shelves={await listShelves(locale, session?.key ?? null)} defaultVat={isGroceryEdition() ? 0 : 0.2} />;
}
