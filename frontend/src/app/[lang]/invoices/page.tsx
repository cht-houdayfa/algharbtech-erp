import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { InvoiceBadge } from "@/components/invoice-badge";
import { Badge, Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { INVOICE_FILTERS, listHref, PAGE_SIZE, parseFilter, parsePage } from "@/lib/invoice-query";
import { listInvoices } from "@/lib/invoices";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function InvoicesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="invoices" path="/invoices">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{dict.invoices.title}</h1>
        <Link href={`/${locale}/invoices/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {dict.dashboard.newInvoice}
        </Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <InvoiceList dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function InvoiceList({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  const t = dict.invoices;
  const sp = await searchParams;
  const filter = parseFilter(sp.filter);
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await listInvoices(locale, session?.key ?? null, filter, q, page);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.dashboard.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/invoices`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const cols = t.columns;

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t.title} className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {INVOICE_FILTERS.map((f) => (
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
                {(["number", "customer", "date", "due", "total", "residual", "status"] as const).map((c) => (
                  <th key={c} className={`py-2 pe-4 font-medium ${c === "total" || c === "residual" ? "text-end" : "text-start"}`}>{cols[c]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                  <td className="py-3 pe-4 font-medium">
                    <Link href={`${base}/${r.id}`} className="text-brand-700 hover:underline"><bdi>{r.number || t.draftNumber}</bdi></Link>
                    {r.refund && <span className="ms-2"><Badge tone="warning">{t.refund}</Badge></span>}
                  </td>
                  <td className="py-3 pe-4">{r.customer}</td>
                  <td className="py-3 pe-4 text-ink-500">{r.date ? formatDate(r.date, locale) : "—"}</td>
                  <td className="py-3 pe-4 text-ink-500">{r.due ? formatDate(r.due, locale) : "—"}</td>
                  <td className="py-3 pe-4 text-end tabular-nums"><bdi>{formatMAD(r.total, locale)}</bdi></td>
                  <td className="py-3 pe-4 text-end tabular-nums"><bdi>{r.residual ? formatMAD(r.residual, locale) : "—"}</bdi></td>
                  <td className="py-3"><InvoiceBadge status={r.status} dict={dict} /></td>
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
