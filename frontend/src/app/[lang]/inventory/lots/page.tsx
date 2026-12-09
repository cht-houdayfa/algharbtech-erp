import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { InventoryTabs } from "@/components/inventory-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatQty } from "@/lib/format";
import { listHref, PAGE_SIZE, parsePage } from "@/lib/invoice-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { listLots } from "@/lib/stock";
import { LOT_FILTERS, parseLotFilter } from "@/lib/stock-query";
import { LotBadge } from "../lot-badge";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function LotsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.stock.lots;
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory">
      <InventoryTabs dict={dict} locale={locale} active="lots" />
      <h1 className="text-2xl font-bold">{t.pageTitle}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <LotsView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function LotsView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const st = dict.stock;
  const t = st.lots;
  const sp = await searchParams;
  const filter = parseLotFilter(sp.filter);
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await listLots(locale, session?.key ?? null, filter, q, page);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/inventory/lots`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const kpis: [string, number, string][] = [
    [t.kpis.count, data.totals.count, "text-ink-900"],
    [t.kpis.expiring, data.totals.expiring, data.totals.expiring ? "text-warning-700" : "text-ink-900"],
    [t.kpis.expired, data.totals.expired, data.totals.expired ? "text-danger-700" : "text-ink-900"],
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {kpis.map(([label, value, cls]) => (
          <Card key={label}>
            <p className="text-sm text-ink-500">{label}</p>
            <p className={`mt-2 text-2xl font-bold tabular-nums ${cls}`}>{formatQty(value, locale)}</p>
          </Card>
        ))}
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label={t.pageTitle} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
            {LOT_FILTERS.map((f) => (
              <Link key={f} href={listHref(base, { filter: f, q })} aria-current={f === filter ? "page" : undefined}
                className={`rounded-lg px-3 py-1.5 ${f === filter ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
                {t.filters[f]}
              </Link>
            ))}
          </nav>
          <form action={base} className="flex gap-2">
            {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} w-64`} />
            <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{st.searchButton}</button>
          </form>
        </div>
        <p className="mb-3 flex items-center gap-3 text-sm text-ink-500">
          <span>{t.count.replace("{count}", String(data.total))}</span>
          {data.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
        </p>
        {data.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-500">{t.emptyList}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 pe-4 text-start font-medium">{t.lot}</th>
                  <th className="py-2 pe-4 text-start font-medium">{st.columns.product}</th>
                  <th className="py-2 pe-4 text-end font-medium">{st.quantity}</th>
                  <th className="py-2 pe-4 text-start font-medium">{t.expiry}</th>
                  <th className="py-2 text-start font-medium">{st.columns.status}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                    <td className="py-3 pe-4 font-medium"><bdi dir="ltr">{r.name}</bdi>
                      <span className="block text-xs font-normal text-ink-500">{t.tracking[r.tracking]}</span>
                    </td>
                    <td className="py-3 pe-4"><Link href={`/${locale}/inventory/${r.product_id}`} className="text-brand-700 hover:underline">{r.product}</Link></td>
                    <td className="py-3 pe-4 text-end font-semibold tabular-nums"><bdi>{formatQty(r.qty, locale)} {r.uom}</bdi></td>
                    <td className="whitespace-nowrap py-3 pe-4">{r.expiry ? formatDate(r.expiry.slice(0, 10), locale) : "—"}</td>
                    <td className="py-3"><LotBadge status={r.status} t={st} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="mt-4 flex items-center justify-between text-sm">
            {page > 1 ? <Link href={listHref(base, { filter, q, page: page - 1 })} className="rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{st.previous}</Link> : <span />}
            <span className="text-ink-500">{st.page.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
            {page < pages ? <Link href={listHref(base, { filter, q, page: page + 1 })} className="rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{st.next}</Link> : <span />}
          </nav>
        )}
      </Card>
    </div>
  );
}
