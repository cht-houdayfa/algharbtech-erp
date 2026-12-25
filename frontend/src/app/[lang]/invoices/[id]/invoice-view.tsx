import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { InvoiceBadge } from "@/components/invoice-badge";
import { Badge, Card } from "@/components/ui";
import { localeMeta, locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { moveLabels } from "@/i18n/move-labels";
import { formatDate, formatMAD, formatMoney, formatRate } from "@/lib/format";
import type { MoveKind } from "@/lib/invoice-query";
import { invoiceCurrencies } from "@/lib/currency";
import { getCreditInfo, getInvoice, paymentJournals, type CreditInfo } from "@/lib/invoices";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { CreditForm } from "./credit-form";
import { PaymentForm, ValidateButton } from "./invoice-actions";

export type Params = Promise<{ id: string }>;

/** One customer invoice or vendor bill: facts, lines, totals, validation and payments. */
export async function InvoiceView({ dict, locale, params, kind = "sale" }: {
  dict: Dictionary; locale: Locale; params: Params; kind?: MoveKind;
}) {
  await connection();
  const t = moveLabels(dict, kind);
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  const key = session?.key ?? null;
  let inv;
  let credit: CreditInfo | null = null;
  let journals: Awaited<ReturnType<typeof paymentJournals>> = [];
  try {
    inv = Number.isInteger(id) && id > 0 ? await getInvoice(locale, key, id, kind) : null;
    journals = inv?.state === "posted" && inv.residual > 0 ? await paymentJournals(key) : [];
    if (key && kind === "sale" && inv?.state === "posted") credit = await getCreditInfo(locale, key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) inv = null;
    else throw e;
  }
  if (!inv) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMoney(n, inv.currency, locale)}</bdi>;
  const foreign = inv.currency !== "MAD";
  // Today's rate, so a foreign-currency document can be paid in dirhams.
  const todayRate = foreign && journals.length > 0
    ? (await invoiceCurrencies(locale, key)).find((c) => c.code === inv.currency)?.rate ?? null
    : null;
  const c = dict.credit;
  const today = new Date().toISOString().slice(0, 10);
  const facts: [string, React.ReactNode][] = [
    [t.customer, inv.customer],
    [t.ice, inv.ice ? <bdi dir="ltr">{inv.ice}</bdi> : "—"],
    [t.date, inv.date ? formatDate(inv.date, locale) : "—"],
    [t.due, inv.due ? formatDate(inv.due, locale) : "—"],
    ...(inv.ref ? [[t.ref, <bdi key="ref">{inv.ref}</bdi>] as [string, React.ReactNode]] : []),
    ...(credit?.original ? [
      [c.corrects, <Link key="original" href={`/${locale}/invoices/${credit.original.id}`} className="text-brand-700 hover:underline"><bdi>{credit.original.name}</bdi></Link>] as [string, React.ReactNode],
      ...(credit.reason ? [[c.reason, credit.reason], [c.by, <bdi key="by">{credit.by}</bdi>]] as [string, React.ReactNode][] : []),
    ] : []),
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
            <div className="flex flex-col items-end gap-2">
              {inv.state === "draft" && <ValidateButton t={t} locale={locale} id={inv.id} kind={kind} />}
              {kind === "sale" && inv.state === "posted" && inv.source === "odoo" && (
                <a href={`/${locale}/invoices/${inv.id}/pdf`}
                  className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.downloadPdf}</a>
              )}
              {credit && inv.refund && (
                <span className="flex gap-3 text-xs">
                  {locales.map((l) => <a key={l} href={`/${locale}/invoices/${inv.id}/pdf?doc=${l}`} className="text-brand-700 hover:underline">{localeMeta[l].label}</a>)}
                </span>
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
            {foreign && inv.total > 0 && (
              <div className="mt-1 rounded-xl bg-sand-100 px-3 py-2 text-xs text-ink-700">
                {t.inMad.replace("{amount}", formatMAD(inv.totalMad, locale))}
                <span className="block text-ink-500" dir="ltr">1 {inv.currency} = {formatRate(inv.totalMad / inv.total, locale)} MAD</span>
              </div>
            )}
          </dl>
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        {inv.state === "posted" && inv.residual > 0 && !inv.refund && (
          <Card>
            <h2 className="mb-4 font-semibold">{t.recordPayment}</h2>
            <PaymentForm t={t} locale={locale} id={inv.id} kind={kind} residual={inv.residual} currency={inv.currency} rate={todayRate} today={today} journals={journals} />
          </Card>
        )}
        {inv.refund && kind === "sale" && credit && inv.residual > 0 && (
          <Card>
            <h2 className="mb-1 font-semibold">{c.giveBack}</h2>
            <p className="mb-4 text-xs text-ink-500">{credit.rest === "keep" ? c.giveBackKept : c.giveBackHelp}</p>
            <PaymentForm t={{ ...t, record: c.recordRefund, journal: c.paidFrom }} locale={locale} id={inv.id} kind={kind} residual={inv.residual}
              currency={inv.currency} rate={todayRate} today={today} journals={journals} />
          </Card>
        )}
        {credit && (credit.can_credit || credit.credits.length > 0) && (
          <Card>
            <h2 className="mb-1 font-semibold">{c.title}</h2>
            <p className="mb-4 text-xs text-ink-500">{credit.can_credit ? c.help : c.all}</p>
            {credit.credits.length > 0 && (
              <ul className="mb-4 flex flex-col gap-3 text-sm">
                {credit.credits.map((n) => (
                  <li key={n.id} className="flex items-start justify-between gap-3 border-b border-sand-100 pb-3 last:border-0">
                    <div className="min-w-0">
                      <Link href={`/${locale}/invoices/${n.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{n.name}</bdi></Link>
                      {n.reason && <p>{n.reason}</p>}
                      <p className="text-xs text-ink-500"><bdi>{formatDate(n.date, locale)}</bdi>{n.by && <> · <bdi>{n.by}</bdi></>}</p>
                    </div>
                    <span className="whitespace-nowrap tabular-nums">{money(-n.total)}</span>
                  </li>
                ))}
              </ul>
            )}
            {credit.can_credit && <CreditForm t={c} locale={locale} id={inv.id} info={credit} currency={inv.currency} date={inv.date} today={today} />}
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
                  <span className="tabular-nums">{p.exchange ? <bdi>{formatMoney(p.amount, "MAD", locale)}</bdi> : money(p.amount)}</span>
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
