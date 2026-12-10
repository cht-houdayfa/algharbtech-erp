import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getReplenishment } from "@/lib/replenishment";
import { requireSession } from "@/lib/session";
import { parseWarehouseId } from "@/lib/warehouse-query";
import { warehouseOptions } from "@/lib/warehouses";
import { PurchaseTabs } from "../purchase-tabs";
import { ReplenishForm } from "./replenish-form";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ReplenishmentPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.replenishment;
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases/replenishment">
      <PurchaseTabs dict={dict} locale={locale} active="replenishment" />
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.replenishment;
  const sp = await searchParams;
  const warehouse = parseWarehouseId(Array.isArray(sp.warehouse) ? sp.warehouse[0] : sp.warehouse) ?? undefined;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data, warehouses;
  try {
    [data, warehouses] = await Promise.all([
      getReplenishment(locale, session?.key ?? null, warehouse), warehouseOptions(locale, session?.key ?? null)]);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-3 text-sm text-ink-500">
          <span>{t.count.replace("{n}", String(data.rows.length))}</span>
          {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
        </p>
        {warehouses.length > 1 && (
          <form className="flex gap-2">
            <select name="warehouse" defaultValue={warehouse ?? ""} aria-label={dict.warehouses.filter} className={`${inputClass} w-52`}>
              <option value="">{dict.warehouses.all}</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.filter}</button>
          </form>
        )}
      </div>
      <ReplenishForm t={t} locale={locale} rows={data.rows} suppliers={data.suppliers} />
    </>
  );
}
