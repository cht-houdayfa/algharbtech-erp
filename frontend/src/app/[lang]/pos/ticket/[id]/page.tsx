import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { ticket as getTicket } from "@/lib/pos";
import { requireSession } from "@/lib/session";
import { PrintButton } from "../../print-button";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

/** The receipt, laid out for an 80 mm printer; printing hides everything else. */
export default async function TicketPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <main className="min-h-screen bg-sand-50 px-4 py-8 print:bg-white print:p-0">
      <Suspense fallback={<div className="mx-auto h-96 max-w-[80mm] animate-pulse rounded-card bg-sand-100" />}>
        <Receipt dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Receipt({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.pos;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !odooConfigured()) notFound();
  const session = await requireSession(locale);
  let r;
  try {
    r = await getTicket(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
  const sp = await searchParams;
  const isNew = sp.new === "1";
  const refunded = sp.refunded === "1";
  const money = (n: number) => formatMoney(n, r.currency, locale);
  const c = r.company;
  return (
    <>
      <div className="mx-auto mb-6 flex max-w-md flex-wrap items-center justify-between gap-3 print:hidden">
        {isNew ? <p className="text-sm font-semibold text-success-700">{t.saleDone.replace("{change}", money(r.change))}</p>
          : refunded ? <p className="text-sm font-semibold text-success-700">{t.refundDone.replace("{amount}", money(-r.total))}</p> : <span />}
        <div className="flex flex-wrap gap-2">
          {r.invoice && <Link href={`/${locale}/invoices/${r.invoice.id}`} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.seeInvoice} <bdi>{r.invoice.name}</bdi></Link>}
          {r.can_refund && <Link href={`/${locale}/pos/ticket/${r.id}/refund`} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-danger-700 ring-1 ring-sand-200 hover:bg-sand-100">{t.refund}</Link>}
          <PrintButton label={t.print} />
          <Link href={`/${locale}/pos/${r.session_id}`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.newSale}</Link>
        </div>
      </div>
      <article className="mx-auto w-full max-w-[80mm] bg-white p-4 font-mono text-[12px] leading-snug text-ink-900 shadow-sm ring-1 ring-sand-200 print:shadow-none print:ring-0">
        <header className="mb-2 text-center">
          <h1 className="text-sm font-bold">{c.name}</h1>
          {c.street && <p>{c.street}</p>}
          {c.city && <p>{c.city}</p>}
          {c.phone && <p dir="ltr">{c.phone}</p>}
          <p dir="ltr">{[c.ice && `ICE ${c.ice}`, c.if && `IF ${c.if}`, c.rc && `RC ${c.rc}`].filter(Boolean).join(" · ")}</p>
        </header>
        <div className="border-y border-dashed border-ink-500 py-1.5">
          {r.refund && <p className="font-bold">{t.refundTicket}{r.refunded_order && <> · <bdi>{r.refunded_order.name}</bdi></>}</p>}
          <p>{t.ticketNo} <bdi>{r.name}</bdi></p>
          <p>{formatDateTime(r.date, locale)} · {r.register}</p>
          <p>{t.cashier}: {r.cashier}</p>
          {r.customer && <p>{t.customer}: {r.customer}{r.customer_ice && <span dir="ltr"> · ICE {r.customer_ice}</span>}</p>}
          {r.invoice && <p>{t.invoice}: <bdi>{r.invoice.name}</bdi></p>}
        </div>
        <table className="my-1.5 w-full">
          <tbody>
            {r.lines.map((l, i) => (
              <tr key={i} className="align-top">
                <td className="py-0.5">
                  {l.name}
                  <span className="block text-ink-500"><bdi>{formatQty(l.qty, locale)}{l.weighed ? ` ${l.uom}` : ""} × {money(l.unit)}</bdi>{l.discount ? ` (−${formatQty(l.discount, locale)}%)` : ""}</span>
                  {l.lot && <span className="block text-ink-500">{t.lot} <bdi>{l.lot}</bdi></span>}
                </td>
                <td className="py-0.5 text-end tabular-nums"><bdi>{money(l.total)}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border-t border-dashed border-ink-500 pt-1.5">
          <p className="flex justify-between text-sm font-bold"><span>{t.totalTtc}</span><bdi>{money(r.total)}</bdi></p>
          {r.payments.map((p, i) => (
            <p key={i} className="flex justify-between"><span>{p.type === "cash" ? t.cash : p.type === "pay_later" ? t.credit.method : p.method}</span><bdi>{money(p.amount)}</bdi></p>
          ))}
          {r.balance !== false && <p className="mt-1 flex justify-between border-t border-dashed border-ink-500 pt-1 font-bold"><span>{t.credit.balance}</span><bdi>{money(r.balance)}</bdi></p>}
          {r.change > 0 && <p className="flex justify-between"><span>{t.change}</span><bdi>{money(r.change)}</bdi></p>}
        </div>
        {r.taxes.some((x) => x.amount !== 0) && <table className="mt-1.5 w-full border-t border-dashed border-ink-500">
          <thead><tr><th className="pt-1 text-start font-normal">{t.rate}</th><th className="pt-1 text-end font-normal">{t.base}</th><th className="pt-1 text-end font-normal">{t.vatAmount}</th></tr></thead>
          <tbody>
            {r.taxes.map((x) => (
              <tr key={x.rate}><td>{formatQty(x.rate, locale)}%</td><td className="text-end tabular-nums"><bdi>{money(x.base)}</bdi></td><td className="text-end tabular-nums"><bdi>{money(x.amount)}</bdi></td></tr>
            ))}
          </tbody>
        </table>}
        <p className="mt-3 text-center">{t.thanks}</p>
      </article>
    </>
  );
}
