import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { InvoiceBadge } from "@/components/invoice-badge";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getOrder } from "@/lib/sales";
import { requireSession } from "@/lib/session";
import { CreatedBanner } from "../../created-banner";
import { SaleBadge, SaleInvoiceBadge } from "../sale-badges";
import { OrderAction } from "./order-actions";

type Params = Promise<{ id: string }>;

export default async function OrderPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="sales" path="/sales">
      <Link href={`/${locale}/sales`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.sales.back}</Link>
      <Suspense>
        <CreatedBanner template={dict.sales.created} />
        <CreatedBanner template={dict.sales.confirmed} param="confirmed" />
        <CreatedBanner template={dict.sales.delivered} param="delivered" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <OrderView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function OrderView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.sales;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let order;
  try {
    order = Number.isInteger(id) && id > 0 ? await getOrder(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) order = null;
    else throw e;
  }
  if (!order) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMoney(n, order.currency, locale)}</bdi>;
  const facts: [string, ReactNode][] = [
    [t.customer, order.customer],
    [t.ice, order.ice ? <bdi dir="ltr">{order.ice}</bdi> : "—"],
    [t.date, order.date ? formatDate(order.date, locale) : "—"],
    [t.validity, order.validity ? formatDate(order.validity, locale) : "—"],
    ...(order.ref ? [[t.ref, <bdi key="ref">{order.ref}</bdi>] as [string, ReactNode]] : []),
  ];
  const quotation = order.status === "quotation" || order.status === "sent";
  const inv = dict.invoices;

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold"><bdi>{order.number}</bdi></h1>
              <p className="mt-2 flex gap-2">
                <SaleBadge status={order.status} dict={dict} />
                <SaleInvoiceBadge status={order.invoiceStatus} dict={dict} />
                {order.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              </p>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {order.source === "odoo" && order.status !== "cancel" && (
                <a href={`/${locale}/sales/${order.id}/pdf`}
                  className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.downloadPdf}</a>
              )}
              {quotation && <OrderAction t={t} locale={locale} id={order.id} kind="confirm" />}
              {order.status === "order" && order.invoiceStatus === "toInvoice" && (
                <OrderAction t={t} locale={locale} id={order.id} kind="invoice" />
              )}
            </div>
          </div>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-500">{k}</dt>
                <dd className="mt-1 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <h2 className="mb-4 font-semibold">{inv.lines}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 pe-4 text-start font-medium">{inv.description}</th>
                  <th className="py-2 pe-4 text-end font-medium">{inv.qty}</th>
                  <th className="py-2 pe-4 text-end font-medium">{inv.unitPrice}</th>
                  <th className="py-2 pe-4 text-start font-medium">{inv.taxes}</th>
                  <th className="py-2 text-end font-medium">{inv.subtotal}</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((l, i) => l.kind === "product" ? (
                  <tr key={i} className="border-b border-sand-100 last:border-0">
                    <td className="py-3 pe-4">{l.name}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{l.qty}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{money(l.price)}</td>
                    <td className="py-3 pe-4 text-ink-500">{l.taxes || "—"}</td>
                    <td className="py-3 text-end tabular-nums">{money(l.subtotal)}</td>
                  </tr>
                ) : (
                  <tr key={i} className="border-b border-sand-100">
                    <td colSpan={5} className={`py-3 ${l.kind === "section" ? "font-semibold" : "italic text-ink-500"}`}>{l.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ms-auto mt-4 flex max-w-xs flex-col gap-2 text-sm">
            <Total label={inv.untaxed} value={money(order.untaxed)} />
            <Total label={inv.vat} value={money(order.tax)} />
            <Total label={inv.total} value={money(order.total)} strong />
          </dl>
        </Card>
      </div>

      <div className="flex flex-col gap-6">
      {order.deliveries.length > 0 && (
        <Card>
          <div className="mb-3 flex items-start justify-between gap-3">
            <h2 className="font-semibold">{t.deliveries}</h2>
            {order.deliveries.some((d) => d.state !== "done" && d.state !== "cancel") && (
              <OrderAction t={t} locale={locale} id={order.id} kind="deliver" variant="secondary" />
            )}
          </div>
          <ul className="flex flex-col gap-4 text-sm">
            {order.deliveries.map((d) => (
              <li key={d.id}>
                <p className="mb-2 flex items-center justify-between gap-3">
                  <span className="flex flex-wrap items-center gap-3">
                    <span className="font-medium"><bdi>{d.name}</bdi></span>
                    {d.state !== "done" && d.state !== "cancel" && order.source === "odoo" && (
                      <Link href={`/${locale}/inventory/operations/${d.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.partialDeliver}</Link>
                    )}
                  </span>
                  <Badge tone={d.state === "done" ? "success" : d.state === "cancel" ? "neutral" : "warning"}>
                    {(t.deliveryStates as Record<string, string>)[d.state] ?? d.state}
                  </Badge>
                </p>
                <ul className="flex flex-col gap-1 text-ink-500">
                  {d.lines.map((l, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>{l.product}</span>
                      <span className="tabular-nums">
                        <bdi>{formatQty(d.state === "done" ? l.done : l.qty, locale)} {l.uom}</bdi>
                        {d.state !== "done" && l.available < l.qty && (
                          <span className="ms-2 text-danger-700">{t.shortStock.replace("{qty}", formatQty(l.available, locale))}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="h-fit">
        <h2 className="mb-3 font-semibold">{t.invoices}</h2>
        {order.invoices.length === 0 ? (
          <p className="text-sm text-ink-500">{t.noInvoices}</p>
        ) : (
          <ul className="flex flex-col gap-3 text-sm">
            {order.invoices.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3">
                <Link href={`/${locale}/invoices/${m.id}`} className="font-medium text-brand-700 hover:underline">
                  <bdi>{m.number || t.draftInvoice}</bdi>
                </Link>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{money(m.total)}</span>
                  <InvoiceBadge status={m.status} dict={dict} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "border-t border-sand-200 pt-2 font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
