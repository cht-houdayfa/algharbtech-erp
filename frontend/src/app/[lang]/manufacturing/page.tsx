import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ManufacturingTabs } from "@/components/manufacturing-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatQty } from "@/lib/format";
import { PAGE_SIZE, parsePage } from "@/lib/invoice-query";
import { listProductions } from "@/lib/mrp";
import { MRP_STATUSES, parseMrpStatus } from "@/lib/mrp-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { ProductionBadge } from "./production-badge";

type Search = Promise<Record<string, string | string[] | undefined>>;

function href(base: string, status: string, q: string, page = 1) {
  const sp = new URLSearchParams();
  if (status !== "todo") sp.set("status", status);
  if (q.trim()) sp.set("q", q.trim());
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

export default async function ManufacturingPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.mrp;
  return (
    <Shell locale={locale} dict={dict} active="manufacturing" path="/manufacturing">
      <ManufacturingTabs dict={dict} locale={locale} active="orders" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <Link href={`/${locale}/manufacturing/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.newOrder}</Link>
      </div>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <List dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function List({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.mrp;
  const sp = await searchParams;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const status = parseMrpStatus(sp.status);
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const session = await requireSession(locale);
  let data;
  try {
    data = await listProductions(locale, session.key, status, q, page);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/manufacturing`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t.title} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {MRP_STATUSES.map((s) => (
            <Link key={s} href={href(base, s, q)} aria-current={s === status ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${s === status ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>
              {t.statuses[s]}
            </Link>
          ))}
        </nav>
        <form action={base} className="flex gap-2">
          {status !== "todo" && <input type="hidden" name="status" value={status} />}
          <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      <p className="mb-3 text-sm text-ink-500">{t.count.replace("{count}", String(data.total))}</p>
      {data.rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-500">{status === "todo" ? t.emptyTodo : t.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 pe-4 text-start font-medium">{t.number}</th>
                <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.qty}</th>
                <th className="py-2 pe-4 text-start font-medium">{t.warehouse}</th>
                <th className="py-2 pe-4 text-start font-medium">{t.date}</th>
                <th className="py-2 text-start font-medium">{t.status}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                  <td className="py-3 pe-4">
                    <Link href={`${base}/${r.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{r.name}</bdi></Link>
                    {r.origin && <span className="block text-xs text-ink-500"><bdi>{r.origin}</bdi></span>}
                  </td>
                  <td className="py-3 pe-4">{r.product.name}{r.lots.length > 0 && <span className="block text-xs text-ink-500" dir="ltr">{r.lots.slice(0, 3).join(", ")}{r.lots.length > 3 ? "…" : ""}</span>}</td>
                  <td className="py-3 pe-4 text-end tabular-nums">{formatQty(r.state === "done" ? r.produced : r.qty, locale)} {r.uom}</td>
                  <td className="py-3 pe-4">{r.warehouse || "—"}</td>
                  <td className="whitespace-nowrap py-3 pe-4">{r.date ? formatDate(r.date.slice(0, 10), locale) : "—"}</td>
                  <td className="py-3"><ProductionBadge t={t} status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={href(base, status, q, page - 1)} className="rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.stock.previous}</Link> : <span />}
          <span className="text-ink-500">{dict.stock.page.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
          {page < pages ? <Link href={href(base, status, q, page + 1)} className="rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.stock.next}</Link> : <span />}
        </nav>
      )}
    </Card>
  );
}
