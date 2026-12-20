import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import { Badge, Card, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getDashboard, getObligations } from "@/lib/data";
import type { Obligation, ObligationStatus } from "@/lib/obligations";
import { monthLabel } from "@/lib/payroll-query";
import { getStockAlerts, type StockAlerts } from "@/lib/replenishment";
import { formatDate, formatMAD, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { CreatedBanner } from "./created-banner";
import { isSchoolEdition } from "@/lib/edition";

const statusTone: Record<string, Tone> = { paid: "success", sent: "brand", draft: "neutral", overdue: "danger" };

export default async function DashboardPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  // The schools edition has no business dashboard: its home is the director's dashboard.
  if (isSchoolEdition()) redirect(`/${locale}/school/dashboard`);
  const d = dict.dashboard;
  return (
    <Shell locale={locale} dict={dict} active="dashboard" path="">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-ink-500">{d.greeting}</p>
          <h1 className="text-2xl font-bold">{d.title}</h1>
        </div>
        <Link href={`/${locale}/invoices/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {d.newInvoice}
        </Link>
      </div>
      <Suspense>
        <CreatedBanner template={d.created} />
      </Suspense>
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardData dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid animate-pulse gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-32 rounded-card bg-sand-100" />)}
    </div>
  );
}

async function DashboardData({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const d = dict.dashboard;
  const session = odooConfigured() ? await requireSession(locale) : null;
  if (session?.area === "crew") redirect(`/${locale}/crew`);
  if (session?.portal) redirect(`/${locale}/parent`);
  if (session?.area === "teacher") redirect(`/${locale}/teacher`);
  let data, obligations, stock;
  try {
    [data, obligations, stock] = await Promise.all([
      getDashboard(locale, session?.key ?? null),
      getObligations(locale, session?.key ?? null),
      getStockAlerts(locale, session?.key ?? null),
    ]);
  } catch (e) {
    // Key revoked or expired on the Odoo side: sign in again.
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{d.noAccess}</p></Card>;
    }
    throw e;
  }
  const kpis = [
    { label: d.kpis.revenue, value: formatMAD(data.revenue, locale) },
    { label: d.kpis.receivables, value: formatMAD(data.receivables, locale) },
    { label: d.kpis.vatDue, value: formatMAD(data.outputVat, locale) },
    { label: d.kpis.employees, value: String(data.employees) },
  ];

  return (
    <>
      <p className="mb-4">
        <Badge tone={data.source === "odoo" ? "success" : "warning"}>{data.source === "odoo" ? d.liveData : d.demoData}</Badge>
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <p className="text-sm text-ink-500">{k.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums"><bdi>{k.value}</bdi></p>
          </Card>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">{d.recentInvoices}</h2>
            <Link href={`/${locale}/invoices`} className="text-sm text-brand-700 hover:underline">{d.viewAll}</Link>
          </div>
          {data.invoices.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-500">{d.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    {(["number", "customer", "date", "amount", "status"] as const).map((c) => (
                      <th key={c} className="py-2 text-start font-medium">{d.columns[c]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-3 pe-4 font-medium"><Link href={`/${locale}/invoices/${inv.id}`} className="text-brand-700 hover:underline"><bdi>{inv.number}</bdi></Link></td>
                      <td className="py-3 pe-4">{inv.customer}</td>
                      <td className="py-3 text-ink-500">{formatDate(inv.date, locale)}</td>
                      <td className="py-3 tabular-nums">{formatMAD(inv.amount, locale)}</td>
                      <td className="py-3"><Badge tone={statusTone[inv.status]}>{d.statuses[inv.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          <ObligationsCard d={d} locale={locale} items={obligations} />
          {stock && <StockAlertsCard d={d} locale={locale} alerts={stock} />}
          <Card className="bg-brand-50 ring-brand-100">
            <h2 className="font-semibold text-brand-900">{d.einvoice.title}</h2>
            <p className="mt-2 text-sm text-brand-700">{d.einvoice.body}</p>
          </Card>
        </div>
      </div>
    </>
  );
}

const obligationTone: Record<ObligationStatus, Tone> = { done: "success", todo: "warning", overdue: "danger", upcoming: "brand" };

function periodText(period: string, locale: Locale, d: Dictionary["dashboard"]) {
  const quarter = /^(\d{4})-Q(\d)$/.exec(period);
  if (quarter) return d.obligations.quarter.replace("{q}", quarter[2]).replace("{year}", quarter[1]);
  const month = /^(\d{4})-(\d{2})$/.exec(period);
  if (month) return monthLabel({ year: Number(month[1]), month: Number(month[2]) }, locale);
  return period;
}

/** What the company must file or pay, with the status read from each module. */
function ObligationsCard({ d, locale, items }: { d: Dictionary["dashboard"]; locale: Locale; items: Obligation[] }) {
  const o = d.obligations;
  const open = items.filter((i) => i.status === "overdue" || i.status === "todo").length;
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{o.title}</h2>
        {items.length > 0 && <Badge tone={open ? "warning" : "success"}>{open ? o.open.replace("{n}", String(open)) : o.allDone}</Badge>}
      </div>
      {items.length === 0 ? <p className="text-sm text-ink-500">{o.none}</p> : (
        <ul className="flex flex-col divide-y divide-sand-200 text-sm">
          {items.map((x) => (
            <li key={x.key} className="py-2.5 first:pt-0 last:pb-0">
              <Link href={`/${locale}${x.href}`} className="group flex items-start justify-between gap-3">
                <span>
                  <span className="font-medium group-hover:text-brand-700 group-hover:underline">
                    {o.items[x.key].replace("{period}", periodText(x.period, locale, d))}
                  </span>
                  <span className="block text-xs text-ink-500">
                    {(x.status === "done" ? o.doneBy : o.dueBy).replace("{date}", formatDate(x.due, locale))}
                    {x.amount ? <> · <bdi>{formatMAD(x.amount, locale)}</bdi></> : null}
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap"><Badge tone={obligationTone[x.status]}>{o.statuses[x.status]}</Badge></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Lots expired or about to expire, and products below their minimum: links to act on each. */
function StockAlertsCard({ d, locale, alerts }: { d: Dictionary["dashboard"]; locale: Locale; alerts: StockAlerts }) {
  const s = d.stockAlerts;
  const total = alerts.expired.count + alerts.expiring.count + alerts.low.count;
  const groups = [
    { key: "expired", tone: "danger" as Tone, href: "/inventory/lots?filter=expired", count: alerts.expired.count,
      items: alerts.expired.items.map((i) => ({ id: `${i.product_id}-${i.lot}`, title: i.product, sub: `${i.lot} · ${formatQty(i.qty, locale)} ${i.uom} · ${formatDate(i.expiry, locale)}` })) },
    { key: "expiring", tone: "warning" as Tone, href: "/inventory/lots?filter=expiring", count: alerts.expiring.count,
      items: alerts.expiring.items.map((i) => ({ id: `${i.product_id}-${i.lot}`, title: i.product, sub: `${i.lot} · ${formatQty(i.qty, locale)} ${i.uom} · ${formatDate(i.expiry, locale)}` })) },
    { key: "low", tone: "warning" as Tone, href: "/purchases/replenishment", count: alerts.low.count,
      items: alerts.low.items.map((i) => ({ id: `${i.product_id}-${i.warehouse}`, title: i.product, sub: s.lowLine.replace("{forecast}", formatQty(i.forecast, locale)).replace("{min}", formatQty(i.min, locale)).replace("{warehouse}", i.warehouse) })) },
  ] as const;
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{s.title}</h2>
        <Badge tone={total ? "warning" : "success"}>{total ? s.open.replace("{n}", String(total)) : s.allGood}</Badge>
      </div>
      {total === 0 ? <p className="text-sm text-ink-500">{s.none}</p> : (
        <div className="flex flex-col divide-y divide-sand-200 text-sm">
          {groups.filter((g) => g.count > 0).map((g) => (
            <div key={g.key} className="py-2.5 first:pt-0 last:pb-0">
              <Link href={`/${locale}${g.href}`} className="mb-1 flex items-center justify-between gap-2 font-medium hover:text-brand-700 hover:underline">
                <span>{s.groups[g.key]}</span>
                <Badge tone={g.tone}>{g.count}</Badge>
              </Link>
              <ul className="flex flex-col gap-1">
                {g.items.map((i) => (
                  <li key={i.id} className="text-xs text-ink-500"><span className="text-ink-900">{i.title}</span> · <bdi>{i.sub}</bdi></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
