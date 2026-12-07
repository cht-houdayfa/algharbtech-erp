import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { InvoiceBadge } from "@/components/invoice-badge";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { getInvoice, paymentJournals } from "@/lib/invoices";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { CreatedBanner } from "../../created-banner";
import { PaymentForm, ValidateButton } from "./invoice-actions";

type Params = Promise<{ id: string }>;

export default async function InvoicePage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="invoices" path="/invoices">
      <Link href={`/${locale}/invoices`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.invoices.back}</Link>
      <Suspense>
        <CreatedBanner template={dict.dashboard.created} />
        <CreatedBanner template={dict.invoices.validated} param="validated" />
        <CreatedBanner template={dict.invoices.paid} param="paid" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <InvoiceView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function InvoiceView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.invoices;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  const key = session?.key ?? null;
  let inv;
  let journals: Awaited<ReturnType<typeof paymentJournals>> = [];
  try {
    inv = Number.isInteger(id) && id > 0 ? await getInvoice(locale, key, id) : null;
    journals = inv?.state === "posted" && inv.residual > 0 ? await paymentJournals(key) : [];
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) inv = null;
    else throw e;
  }
  if (!inv) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  const facts: [string, React.ReactNode][] = [
    [t.customer, inv.customer],
    [t.ice, inv.ice ? <bdi dir="ltr">{inv.ice}</bdi> : "—"],
    [t.date, inv.date ? formatDate(inv.date, locale) : "—"],
    [t.due, inv.due ? formatDate(inv.due, locale) : "—"],
    ...(inv.ref ? [[t.ref, <bdi key="ref">{inv.ref}</bdi>] as [string, React.ReactNode]] : []),
  ];

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold"><bdi>{inv.number || t.draftNumber}</bdi></h1>
              <p className="mt-2 flex gap-2">
                <InvoiceBadge status={inv.status} dict={dict} />
                {inv.refund && <Badge tone="warning">{t.refund}</Badge>}
                {inv.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              </p>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {inv.state === "draft" && <ValidateButton t={t} locale={locale} id={inv.id} />}
              {inv.state === "posted" && inv.source === "odoo" && (
                <a href={`/${locale}/invoices/${inv.id}/pdf`}
                  className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.downloadPdf}</a>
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
          <h2 className="mb-4 font-semibold">{t.lines}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 pe-4 text-start font-medium">{t.description}</th>
                  <th className="py-2 pe-4 text-end font-medium">{t.qty}</th>
                  <th className="py-2 pe-4 text-end font-medium">{t.unitPrice}</th>
                  <th className="py-2 pe-4 text-start font-medium">{t.taxes}</th>
                  <th className="py-2 text-end font-medium">{t.subtotal}</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l, i) => l.kind === "product" ? (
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
            <Total label={t.untaxed} value={money(inv.untaxed)} />
            <Total label={t.vat} value={money(inv.tax)} />
            <Total label={t.total} value={money(inv.total)} strong />
            {inv.state === "posted" && <Total label={t.amountDue} value={money(inv.residual)} strong />}
          </dl>
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        {inv.state === "posted" && inv.residual > 0 && !inv.refund && (
          <Card>
            <h2 className="mb-4 font-semibold">{t.recordPayment}</h2>
            <PaymentForm t={t} locale={locale} id={inv.id} residual={inv.residual} today={today} journals={journals} />
          </Card>
        )}
        <Card>
          <h2 className="mb-3 font-semibold">{t.payments}</h2>
          {inv.payments.length === 0 ? (
            <p className="text-sm text-ink-500">{t.noPayments}</p>
          ) : (
            <ul className="flex flex-col gap-3 text-sm">
              {inv.payments.map((p, i) => (
                <li key={i} className="flex items-start justify-between gap-3 border-b border-sand-100 pb-3 last:border-0 last:pb-0">
                  <div>
                    <p className="font-medium">{p.journal}</p>
                    <p className="text-ink-500">{formatDate(p.date, locale)} · <bdi>{p.ref}</bdi></p>
                  </div>
                  <span className="tabular-nums">{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 ${strong ? "border-t border-sand-200 pt-2 font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
