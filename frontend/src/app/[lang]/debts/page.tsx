import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { listDebts } from "@/lib/debts";
import { formatDateTime, formatMoney } from "@/lib/format";
import { listHref, PAGE_SIZE, parsePage } from "@/lib/invoice-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Customers who owe the shop money, the largest debt first. */
export default async function DebtsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="debts" path="/debts">
      <h1 className="text-2xl font-bold">{dict.debts.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.debts.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.debts;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.pos.needOdoo}</p></Card>;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = parsePage(sp.page);
  const session = await requireSession(locale);
  let data;
  try {
    data = await listDebts(locale, session.key, q, page);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.pos.noAccess}</p></Card>;
    }
    throw e;
  }
  const base = `/${locale}/debts`;
  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const money = (n: number) => <bdi>{formatMoney(n, data.currency, locale)}</bdi>;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card><p className="text-sm text-ink-500">{t.total}</p><p className="mt-2 text-2xl font-bold tabular-nums text-danger-700">{money(data.sum)}</p></Card>
        <Card><p className="text-sm text-ink-500">{t.customers}</p><p className="mt-2 text-2xl font-bold tabular-nums">{data.count}</p></Card>
      </div>
      <Card>
        <form action={base} className="mb-4 flex gap-2">
          <input name="q" defaultValue={q} placeholder={t.search} aria-label={t.search} className={`${inputClass} max-w-sm`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.stock.searchButton}</button>
        </form>
        {data.rows.length === 0 ? <p className="py-10 text-center text-sm text-ink-500">{q ? t.notFound : t.none}</p> : (
          <ul className="flex flex-col divide-y divide-sand-100">
            {data.rows.map((r) => (
              <li key={r.id}>
                <Link href={`${base}/${r.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-sand-50">
                  <span>
                    <span className="font-medium text-brand-700"><bdi>{r.name}</bdi></span>
                    <span className="block text-xs text-ink-500">
                      {r.phone && <><bdi dir="ltr">{r.phone}</bdi> · </>}
                      {r.last_payment ? <>{t.lastPayment} {formatDateTime(r.last_payment, locale)} · {money(r.last_amount)}</> : t.neverPaid}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-lg font-bold tabular-nums">{money(r.balance)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm">
            {page > 1 ? <Link href={listHref(base, { q, page: page - 1 })} className="font-semibold text-brand-700 hover:underline">{dict.stock.previous}</Link> : <span />}
            <span className="text-ink-500">{dict.stock.page.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
            {page < pages ? <Link href={listHref(base, { q, page: page + 1 })} className="font-semibold text-brand-700 hover:underline">{dict.stock.next}</Link> : <span />}
          </div>
        )}
      </Card>
    </div>
  );
}
