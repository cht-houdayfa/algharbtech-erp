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
import { approvalRule } from "@/lib/approvals";
import { getCustomsOverview, getPurchaseOrder } from "@/lib/purchases";
import { requireSession } from "@/lib/session";
import { Decision } from "../../../approvals/approval-actions";
import { CreatedBanner } from "../../../created-banner";
import { PoBadge, PoBillBadge, PoReceiptBadge } from "../po-badges";
import { BillForm, CustomsForm, PoAction } from "./order-actions";

type Params = Promise<{ id: string }>;

export default async function PurchaseOrderPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases/orders">
      <Link href={`/${locale}/purchases/orders`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.po.back}</Link>
      <Suspense>
        <CreatedBanner template={dict.po.created} />
        <CreatedBanner template={dict.po.confirmed} param="confirmed" />
        <CreatedBanner template={dict.po.submitted} param="submitted" />
        <CreatedBanner template={dict.po.received} param="received" />
        <CreatedBanner template={dict.po.customs.cleared} param="cleared" />
        <CreatedBanner template={dict.approvals.approved} param="approved" />
        <CreatedBanner template={dict.approvals.rejected} param="rejected" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <OrderView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function OrderView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.po;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let order;
  try {
    order = Number.isInteger(id) && id > 0 ? await getPurchaseOrder(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) order = null;
    else throw e;
  }
  if (!order) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMoney(n, order.currency, locale)}</bdi>;
  const qty = (n: number) => <bdi>{formatQty(n, locale)}</bdi>;
  const facts: [string, ReactNode][] = [
    [t.supplier, order.supplier],
    [t.ice, order.ice ? <bdi dir="ltr">{order.ice}</bdi> : "—"],
    [t.date, order.date ? formatDate(order.date, locale) : "—"],
    [t.expected, order.expected ? formatDate(order.expected, locale) : "—"],
    ...(order.ref ? [[t.ref, <bdi key="ref">{order.ref}</bdi>] as [string, ReactNode]] : []),
  ];
  const rfq = ["rfq", "sent"].includes(order.status);
  // Above the approval amount, a confirmed order waits for a purchase manager.
  const waiting = order.status === "toApprove";
  const canApprove = waiting && order.source === "odoo" && session ? (await approvalRule(session.key)).canEdit : false;
  const confirmed = order.status === "order";
  const inv = dict.invoices;
  const toReceive = order.receipts.some((r) => r.state !== "done" && r.state !== "cancel");
  const customs = order.source === "odoo" && confirmed ? await getCustomsOverview(locale, session?.key ?? null, order.id) : null;
  const mad = (n: number) => <bdi>{formatMoney(n, "MAD", locale)}</bdi>;

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold"><bdi>{order.number}</bdi></h1>
              <p className="mt-2 flex flex-wrap gap-2">
                <PoBadge status={order.status} dict={dict} />
                {order.receiptStatus !== "none" && <PoReceiptBadge status={order.receiptStatus} dict={dict} />}
                {order.billStatus !== "no" && <PoBillBadge status={order.billStatus} dict={dict} />}
                {order.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              </p>
            </div>
            {rfq && <PoAction t={t} locale={locale} id={order.id} kind="confirm" />}
            {waiting && (canApprove
              ? <Decision t={dict.approvals} locale={locale} id={order.id} from="order" />
              : <p className="max-w-xs text-sm text-warning-700">{dict.approvals.waiting}</p>)}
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
          <h2 className="mb-4 font-semibold">{t.lines}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 pe-4 text-start font-medium">{inv.description}</th>
                  <th className="py-2 pe-4 text-end font-medium">{t.ordered}</th>
                  {confirmed && <th className="py-2 pe-4 text-end font-medium">{t.receivedQty}</th>}
                  {confirmed && <th className="py-2 pe-4 text-end font-medium">{t.billedQty}</th>}
                  <th className="py-2 pe-4 text-end font-medium">{inv.unitPrice}</th>
                  <th className="py-2 pe-4 text-start font-medium">{inv.taxes}</th>
                  <th className="py-2 text-end font-medium">{inv.subtotal}</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((l, i) => l.kind === "product" ? (
                  <tr key={i} className="border-b border-sand-100 last:border-0">
                    <td className="py-3 pe-4">{l.name}</td>
                    <td className="py-3 pe-4 text-end tabular-nums">{qty(l.qty)}</td>
                    {confirmed && <td className="py-3 pe-4 text-end tabular-nums">{qty(l.received)}</td>}
                    {confirmed && <td className="py-3 pe-4 text-end tabular-nums">{qty(l.billed)}</td>}
                    <td className="py-3 pe-4 text-end tabular-nums">{money(l.price)}</td>
                    <td className="py-3 pe-4 text-ink-500">{l.taxes || "—"}</td>
                    <td className="py-3 text-end tabular-nums">{money(l.subtotal)}</td>
                  </tr>
                ) : (
                  <tr key={i} className="border-b border-sand-100">
                    <td colSpan={confirmed ? 7 : 5} className={`py-3 ${l.kind === "section" ? "font-semibold" : "italic text-ink-500"}`}>{l.name}</td>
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
        {order.receipts.length > 0 && (
          <Card>
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="font-semibold">{t.receipts}</h2>
              {toReceive && <PoAction t={t} locale={locale} id={order.id} kind="receive" variant="secondary" />}
            </div>
            <ul className="flex flex-col gap-4 text-sm">
              {order.receipts.map((r) => (
                <li key={r.id}>
                  <p className="mb-2 flex items-center justify-between gap-3">
                    <span className="flex flex-wrap items-center gap-3">
                    <span className="font-medium"><bdi>{r.name}</bdi></span>
                    {r.state !== "done" && r.state !== "cancel" && order.source === "odoo" && (
                      <Link href={`/${locale}/inventory/operations/${r.id}`} className="text-xs font-semibold text-brand-700 hover:underline">{t.partialReceive}</Link>
                    )}
                  </span>
                    <Badge tone={r.state === "done" ? "success" : r.state === "cancel" ? "neutral" : "warning"}>
                      {(t.receiptStates as Record<string, string>)[r.state] ?? r.state}
                    </Badge>
                  </p>
                  <ul className="flex flex-col gap-1 text-ink-500">
                    {r.lines.map((l, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>{l.product}</span>
                        <span className="tabular-nums"><bdi>{formatQty(r.state === "done" ? l.done : l.qty, locale)} {l.uom}</bdi></span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {confirmed && order.billStatus === "toBill" && order.source === "odoo" && (
          <Card>
            <h2 className="mb-3 font-semibold">{t.billTitle}</h2>
            <BillForm t={t} locale={locale} id={order.id} today={new Date().toISOString().slice(0, 10)} />
          </Card>
        )}
        {customs && (customs.can_clear || customs.clearances.length > 0) && (
          <Card>
            <h2 className="mb-3 font-semibold">{t.customs.title}</h2>
            {customs.clearances.length > 0 && (
              <ul className="mb-4 flex flex-col gap-3 text-sm">
                {customs.clearances.map((c) => (
                  <li key={c.bill_id} className="rounded-xl bg-sand-100 px-3 py-2">
                    <p className="flex items-center justify-between gap-3">
                      <span className="font-medium">DUM <bdi dir="ltr">{c.dum}</bdi></span>
                      <Badge tone={c.payment_state === "paid" || c.payment_state === "in_payment" ? "success" : "warning"}>
                        {c.payment_state === "paid" || c.payment_state === "in_payment" ? t.customs.paid : t.customs.toPay}
                      </Badge>
                    </p>
                    <p className="mt-1 text-ink-500">
                      {formatDate(c.date, locale)} · <Link href={`/${locale}/purchases/${c.bill_id}`} className="text-brand-700 hover:underline">{t.customs.bill} <bdi>{c.bill}</bdi></Link>
                    </p>
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                      <div><dt className="text-ink-500">{t.customs.costs}</dt><dd className="tabular-nums">{mad(c.duty)}</dd></div>
                      <div><dt className="text-ink-500">{t.customs.vatShort}</dt><dd className="tabular-nums">{mad(c.vat)}</dd></div>
                      <div><dt className="text-ink-500">{dict.invoices.total}</dt><dd className="font-semibold tabular-nums">{mad(c.total)}</dd></div>
                    </dl>
                    {c.landed_cost && <p className="mt-1 text-xs text-ink-500">{t.customs.spread.replace("{name}", c.landed_cost)}</p>}
                  </li>
                ))}
              </ul>
            )}
            {customs.can_clear && (customs.clearances.length === 0 ? (
              <CustomsForm t={t} locale={locale} id={order.id} today={new Date().toISOString().slice(0, 10)} suggested={customs.suggested_value} />
            ) : (
              // A second DUM is rare (split shipment): keep the form folded so the same one is not recorded twice.
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-brand-700">{t.customs.another}</summary>
                <div className="mt-3">
                  <CustomsForm t={t} locale={locale} id={order.id} today={new Date().toISOString().slice(0, 10)} suggested={customs.suggested_value} />
                </div>
              </details>
            ))}
            {!customs.can_clear && customs.clearances.length === 0 && <p className="text-sm text-ink-500">{t.customs.none}</p>}
          </Card>
        )}
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{t.bills}</h2>
          {order.bills.length === 0 ? (
            <p className="text-sm text-ink-500">{t.noBills}</p>
          ) : (
            <ul className="flex flex-col gap-3 text-sm">
              {order.bills.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <Link href={`/${locale}/purchases/${m.id}`} className="font-medium text-brand-700 hover:underline">
                    <bdi>{m.number || t.draftBill}</bdi>
                    {m.ref && <span className="ms-2 text-xs text-ink-500"><bdi>{m.ref}</bdi></span>}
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
