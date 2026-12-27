import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { InventoryTabs } from "@/components/inventory-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD, formatQty } from "@/lib/format";
import { listHref, PAGE_SIZE, parsePage } from "@/lib/invoice-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { productImage } from "@/lib/product-image";
import { requireSession } from "@/lib/session";
import { listStock } from "@/lib/stock";
import { parseStockFilter, STOCK_FILTERS } from "@/lib/stock-query";
import { parseWarehouseId } from "@/lib/warehouse-query";
import { warehouseOptions } from "@/lib/warehouses";
import { CreatedBanner } from "../created-banner";
import { StockBadge } from "./stock-badge";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function InventoryPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory">
      <InventoryTabs dict={dict} locale={locale} active="products" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{dict.stock.title}</h1>
        <Link href={`/${locale}/inventory/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {dict.stock.newProduct}
        </Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <StockView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function StockView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.stock;
  const sp = await searchParams;
  const filter = parseStockFilter(sp.filter);
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const warehouse = parseWarehouseId(sp.warehouse);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  let warehouses: { id: number; name: string }[] = [];
  try {
    [data, warehouses] = await Promise.all([
      listStock(locale, session?.key ?? null, filter, q, page, warehouse),
      warehouseOptions(locale, session?.key ?? null),
    ]);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/inventory`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const cols = t.columns;
  const kpis: [string, string, string][] = [
    [t.kpis.products, formatQty(data.totals.count, locale), "text-ink-900"],
    [t.kpis.value, formatMAD(data.totals.value, locale), "text-ink-900"],
    [t.kpis.low, String(data.totals.low), data.totals.low ? "text-warning-700" : "text-ink-900"],
    [t.kpis.out, String(data.totals.out), data.totals.out ? "text-danger-700" : "text-ink-900"],
  ];

  return (
    <div className="flex flex-col gap-6">
      <Suspense><CreatedBanner template={t.created} /></Suspense>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value, cls]) => (
          <Card key={label}>
            <p className="text-sm text-ink-500">{label}</p>
            <p className={`mt-2 text-2xl font-bold tabular-nums ${cls}`}><bdi>{value}</bdi></p>
          </Card>
        ))}
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label={t.title} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
            {STOCK_FILTERS.map((f) => (
              <Link key={f} href={withWarehouse(listHref(base, { filter: f, q }), warehouse)} aria-current={f === filter ? "page" : undefined}
                className={`rounded-lg px-3 py-1.5 ${f === filter ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                {t.filters[f]}
              </Link>
            ))}
          </nav>
          <form action={base} className="flex flex-wrap gap-2">
            {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            {warehouses.length > 1 && (
              <select name="warehouse" defaultValue={warehouse ?? ""} aria-label={dict.warehouses.filter} className={`${inputClass} w-48`}>
                <option value="">{dict.warehouses.all}</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            )}
            <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} w-64`} />
            <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
          </form>
        </div>
        <p className="mb-3 flex items-center gap-3 text-sm text-ink-500">
          <span>{t.count.replace("{count}", String(data.total))}</span>
          {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
        </p>
        {data.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr className="border-b border-sand-200">
                  {(["product", "qty", "forecast", "min", "cost", "price", "value", "status"] as const).map((c) => (
                    <th key={c} className={`py-2 pe-4 font-medium ${c === "product" || c === "status" ? "text-start" : "text-end"}`}>{cols[c]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                    <td className="py-3 pe-4">
                      <span className="flex items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a private picture, read as the signed-in user */}
                        {r.image && <img src={productImage(locale, r.id, r.image)} alt="" loading="lazy" className="size-10 shrink-0 rounded-lg bg-white object-contain" />}
                        <span>
                          <Link href={`${base}/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.name}</Link>
                          {r.code && <span className="block text-xs text-ink-500"><bdi>{r.code}</bdi></span>}
                        </span>
                      </span>
                    </td>
                    <td className="py-3 pe-4 text-end font-semibold tabular-nums">{formatQty(r.qty, locale)}{r.weighed ? ` ${r.uom}` : ""}</td>
                    <td className="py-3 pe-4 text-end tabular-nums text-ink-500">{formatQty(r.forecast, locale)}</td>
                    <td className="py-3 pe-4 text-end tabular-nums text-ink-500">{r.min_qty ? formatQty(r.min_qty, locale) : "—"}</td>
                    <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatMAD(r.cost, locale)}</bdi></td>
                    <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatMAD(r.price, locale)}</bdi></td>
                    <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatMAD(r.value, locale)}</bdi></td>
                    <td className="py-3"><StockBadge status={r.status} t={t} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="mt-4 flex items-center justify-between text-sm">
            <PageLink href={page > 1 ? withWarehouse(listHref(base, { filter, q, page: page - 1 }), warehouse) : null} label={t.previous} />
            <span className="text-ink-500">{t.page.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
            <PageLink href={page < pages ? withWarehouse(listHref(base, { filter, q, page: page + 1 }), warehouse) : null} label={t.next} />
          </nav>
        )}
      </Card>
    </div>
  );
}

function withWarehouse(href: string, warehouse: number | null) {
  return warehouse ? `${href}${href.includes("?") ? "&" : "?"}warehouse=${warehouse}` : href;
}

function PageLink({ href, label }: { href: string | null; label: string }) {
  const cls = "rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200";
  return href ? <Link href={href} className={`${cls} hover:bg-sand-100`}>{label}</Link> : <span className={`${cls} opacity-40`}>{label}</span>;
}
