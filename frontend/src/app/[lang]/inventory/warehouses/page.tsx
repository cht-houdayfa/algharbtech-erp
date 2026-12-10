import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { InventoryTabs } from "@/components/inventory-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { listWarehouses } from "@/lib/warehouses";
import { CreatedBanner } from "../../created-banner";
import { WarehouseForm } from "./warehouse-form";

export default async function WarehousesPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.warehouses;
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory/warehouses">
      <InventoryTabs dict={dict} locale={locale} active="warehouses" />
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense><CreatedBanner template={t.created} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  const t = dict.warehouses;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await listWarehouses(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const open = (n: number, href: string) => (n ? <Link href={`/${locale}${href}`} className="font-semibold text-brand-700 hover:underline">{n}</Link> : <span className="text-ink-500">0</span>);
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        {data.source === "demo" && <p className="mb-3"><Badge tone="warning">{dict.dashboard.demoData}</Badge></p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 pe-4 text-start font-medium">{t.name}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.products}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.value}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.receipts}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.deliveries}</th>
                <th className="py-2 text-end font-medium">{t.transfers}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((w) => (
                <tr key={w.id} className="border-b border-sand-100 last:border-0">
                  <td className="py-3 pe-4">
                    <Link href={`/${locale}/inventory?warehouse=${w.id}`} className="font-medium text-brand-700 hover:underline">{w.name}</Link>
                    <span className="block text-xs text-ink-500"><bdi dir="ltr">{w.code}</bdi>{w.city && ` · ${w.city}`}</span>
                  </td>
                  <td className="py-3 pe-4 text-end tabular-nums">{formatQty(w.products, locale)}</td>
                  <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatMAD(w.value, locale)}</bdi></td>
                  <td className="py-3 pe-4 text-end tabular-nums">{open(w.receipts, "/inventory/receipts")}</td>
                  <td className="py-3 pe-4 text-end tabular-nums">{open(w.deliveries, "/inventory/deliveries")}</td>
                  <td className="py-3 text-end tabular-nums">{open(w.transfers, "/inventory/transfers")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="h-fit">
        <h2 className="mb-1 font-semibold">{t.newTitle}</h2>
        <p className="mb-4 text-sm text-ink-500">{t.newHelp}</p>
        {data.can_manage ? <WarehouseForm t={t} locale={locale} /> : <p className="text-sm text-ink-500">{t.noManage}</p>}
      </Card>
    </div>
  );
}
