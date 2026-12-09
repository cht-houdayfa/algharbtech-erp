import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { listHref, PAGE_SIZE, parsePage } from "@/lib/invoice-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { parsePoFilter, PO_FILTERS } from "@/lib/purchase-query";
import { listPurchaseOrders } from "@/lib/purchases";
import { requireSession } from "@/lib/session";
import { PurchaseTabs } from "../purchase-tabs";
import { PoBadge, PoBillBadge, PoReceiptBadge } from "./po-badges";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases/orders">
      <PurchaseTabs dict={dict} locale={locale} active="orders" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{dict.po.tabs.orders}</h1>
        <Link href={`/${locale}/purchases/orders/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {dict.po.newOrder}
        </Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <PoList dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function PoList({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.po;
  const sp = await searchParams;
  const filter = parsePoFilter(sp.filter);
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await listPurchaseOrders(locale, session?.key ?? null, filter, q, page);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/purchases/orders`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t.title} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {PO_FILTERS.map((f) => (
            <Link key={f} href={listHref(base, { filter: f, q })} aria-current={f === filter ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${f === filter ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
              {t.filters[f]}
            </Link>
          ))}
        </nav>
        <form action={base} className="flex gap-2">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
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
                {(["number", "supplier", "date", "total", "status", "receipt", "billing"] as const).map((c) => (
                  <th key={c} className={`py-2 pe-4 font-medium ${c === "total" ? "text-end" : "text-start"}`}>{t.columns[c]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                  <td className="py-3 pe-4 font-medium">
                    <Link href={`${base}/${r.id}`} className="text-brand-700 hover:underline"><bdi>{r.number}</bdi></Link>
                  </td>
                  <td className="py-3 pe-4">{r.supplier}</td>
                  <td className="py-3 pe-4 text-ink-500">{r.date ? formatDate(r.date, locale) : "—"}</td>
                  <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatMoney(r.total, r.currency, locale)}</bdi></td>
                  <td className="py-3 pe-4"><PoBadge status={r.status} dict={dict} /></td>
                  <td className="py-3 pe-4"><PoReceiptBadge status={r.receiptStatus} dict={dict} /></td>
                  <td className="py-3"><PoBillBadge status={r.billStatus} dict={dict} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm">
          <PageLink href={page > 1 ? listHref(base, { filter, q, page: page - 1 }) : null} label={t.previous} />
          <span className="text-ink-500">{t.page.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
          <PageLink href={page < pages ? listHref(base, { filter, q, page: page + 1 }) : null} label={t.next} />
        </nav>
      )}
    </Card>
  );
}

function PageLink({ href, label }: { href: string | null; label: string }) {
  const cls = "rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200";
  return href ? <Link href={href} className={`${cls} hover:bg-sand-100`}>{label}</Link> : <span className={`${cls} opacity-40`}>{label}</span>;
}
