import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ManufacturingTabs } from "@/components/manufacturing-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney, formatQty, formatPercent } from "@/lib/format";
import { listBoms } from "@/lib/mrp";
import { margin } from "@/lib/mrp-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function BomsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.mrp;
  return (
    <Shell locale={locale} dict={dict} active="manufacturing" path="/manufacturing">
      <ManufacturingTabs dict={dict} locale={locale} active="boms" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{t.tabs.boms}</h1>
        <Link href={`/${locale}/manufacturing/boms/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.newBom}</Link>
      </div>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.bomsIntro}</p>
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
  const q = typeof sp.q === "string" ? sp.q : "";
  const session = await requireSession(locale);
  let data;
  try {
    data = await listBoms(locale, session.key, q);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => formatMoney(n, data.currency, locale);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-500">{t.bomsCount.replace("{count}", String(data.total))}</p>
        <form action={`/${locale}/manufacturing/boms`} className="flex gap-2">
          <input name="q" defaultValue={q} placeholder={t.searchBom} aria-label={t.searchBom} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      {data.rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-500">{t.noBoms}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 pe-4 text-start font-medium">{t.product}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.makes}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.components}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.unitCost}</th>
                <th className="py-2 pe-4 text-end font-medium">{t.price}</th>
                <th className="py-2 text-end font-medium">{t.margin}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((b) => {
                const m = margin(b.price, b.unit_cost);
                return (
                  <tr key={b.id} className="border-b border-sand-100 last:border-0 hover:bg-sand-50">
                    <td className="py-3 pe-4">
                      <Link href={`/${locale}/manufacturing/boms/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.product.name}</Link>
                      {(b.code || b.product.code) && <span className="block text-xs text-ink-500" dir="ltr">{[b.product.code, b.code].filter(Boolean).join(" · ")}</span>}
                    </td>
                    <td className="py-3 pe-4 text-end tabular-nums">{formatQty(b.qty, locale)} {b.uom}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{b.components}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{money(b.unit_cost)}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{b.price ? money(b.price) : "—"}</td>
                    <td className={`py-3 text-end tabular-nums ${m.amount < 0 ? "text-danger-700" : ""}`}>{m.rate === null ? "—" : formatPercent(m.rate, locale)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
