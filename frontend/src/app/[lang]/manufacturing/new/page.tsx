import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ManufacturingTabs } from "@/components/manufacturing-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { listBoms } from "@/lib/mrp";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { warehouseOptions } from "@/lib/warehouses";
import { OrderForm } from "./order-form";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function NewProductionPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="manufacturing" path="/manufacturing">
      <ManufacturingTabs dict={dict} locale={locale} active="orders" />
      <h1 className="mb-6 text-2xl font-bold">{dict.mrp.newOrder}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Form dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Form({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.mrp;
  const sp = await searchParams;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let boms, warehouses;
  try {
    [boms, warehouses] = await Promise.all([listBoms(locale, session.key), warehouseOptions(locale, session.key)]);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  if (boms.rows.length === 0) {
    return (
      <Card>
        <p className="text-sm text-ink-500">{t.orderForm.noBom}</p>
        <Link href={`/${locale}/manufacturing/boms/new`} className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">{t.newBom}</Link>
      </Card>
    );
  }
  const bom = Number(sp.bom);
  return <OrderForm t={t} locale={locale} boms={boms.rows} warehouses={warehouses} initialBom={boms.rows.some((b) => b.id === bom) ? bom : boms.rows[0].id} />;
}
