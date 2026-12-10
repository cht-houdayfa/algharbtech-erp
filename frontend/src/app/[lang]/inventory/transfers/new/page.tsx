import { Suspense } from "react";
import { connection } from "next/server";
import { InventoryTabs } from "@/components/inventory-tabs";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { warehouseOptions } from "@/lib/warehouses";
import { TransferForm } from "./transfer-form";

export default async function NewTransferPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory/transfers">
      <InventoryTabs dict={dict} locale={locale} active="transfers" />
      <h1 className="mb-6 text-2xl font-bold">{dict.warehouses.newTransfer}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Form dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Form({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const session = odooConfigured() ? await requireSession(locale) : null;
  const warehouses = await warehouseOptions(locale, session?.key ?? null);
  return <TransferForm t={dict.warehouses} invoice={dict.invoice} locale={locale} warehouses={warehouses} />;
}
