import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { StockAlertsCard } from "@/components/stock-alerts-card";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { shopToday } from "@/lib/debts";
import { formatDateTime, formatMoney } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getStockAlerts } from "@/lib/replenishment";
import { requireSession } from "@/lib/session";

/** Grocery edition's home: today's takings, the drawer, what customers owe, and stock to watch. */
export function ShopHome({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  return (
    <Shell locale={locale} dict={dict} active="dashboard" path="">
      <h1 className="mb-6 text-2xl font-bold">{dict.shop.title}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.shop;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.pos.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let day, stock;
  try {
    [day, stock] = await Promise.all([shopToday(locale, session.key), getStockAlerts(locale, session.key)]);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.pos.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMoney(n, day.currency, locale)}</bdi>;
  const kpis = [
    { label: t.sales, value: day.sales, sub: t.orders.replace("{n}", String(day.orders)) },
    { label: t.received, value: day.cash + day.card + day.debts_paid, sub: t.receivedSub },
    { label: t.credit, value: day.credit, sub: t.creditSub },
    { label: t.debts, value: day.debts_total, sub: t.debtors.replace("{n}", String(day.debtors)) },
  ];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <p className="text-sm text-ink-500">{k.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{money(k.value)}</p>
            <p className="mt-1 text-xs text-ink-500">{k.sub}</p>
          </Card>
        ))}
      </div>
      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{t.till}</h2>
          {day.tills.length === 0 ? (
            <>
              <p className="mb-4 text-sm text-ink-500">{t.closed}</p>
              <Link href={`/${locale}/pos`} className="inline-flex rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{dict.pos.open}</Link>
            </>
          ) : (
            <ul className="flex flex-col divide-y divide-sand-100">
              {day.tills.map((s) => (
                <li key={s.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium">{s.register}<span className="block text-xs font-normal text-ink-500">{s.user}{s.start && <> · {formatDateTime(s.start, locale)}</>}</span></span>
                    <span className="text-end font-bold tabular-nums">{money(s.cash)}<span className="block text-xs font-normal text-ink-500">{t.inDrawer}</span></span>
                  </div>
                  <Link href={`/${locale}/pos/${s.id}`} className="mt-3 flex justify-center rounded-xl bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-700">{dict.pos.sell}</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="h-fit">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">{t.topDebtors}</h2>
            <Link href={`/${locale}/debts`} className="text-sm text-brand-700 hover:underline">{dict.dashboard.viewAll}</Link>
          </div>
          {day.top_debtors.length === 0 ? <p className="text-sm text-ink-500">{dict.debts.none}</p> : (
            <ul className="flex flex-col divide-y divide-sand-100 text-sm">
              {day.top_debtors.map((c) => (
                <li key={c.id}>
                  <Link href={`/${locale}/debts/${c.id}`} className="flex items-center justify-between gap-2 py-2.5 hover:text-brand-700">
                    <span className="font-medium"><bdi>{c.name}</bdi></span>
                    <span className="font-semibold tabular-nums">{money(c.balance)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {stock && <StockAlertsCard d={dict.dashboard} locale={locale} alerts={stock} />}
      </div>
    </>
  );
}
