import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card, type Tone } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { debtDetail, type DebtEntry } from "@/lib/debts";
import { formatDateTime, formatMoney } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { PayForm } from "./pay-form";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;
const tone: Record<DebtEntry["kind"], Tone> = { sale: "warning", refund: "neutral", invoice: "warning", payment: "success", other: "neutral" };

/** One customer's page of the notebook: what they owe, what they took and what they paid. */
export default async function DebtPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="debts" path="/debts">
      <Link href={`/${locale}/debts`} className="mb-2 inline-block text-sm text-brand-700 hover:underline">{dict.debts.back}</Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.debts;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !odooConfigured()) notFound();
  const session = await requireSession(locale);
  let c;
  try {
    c = await debtDetail(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && [403, 404, 422].includes(e.status)) notFound();
    throw e;
  }
  const paid = Number((await searchParams).paid);
  const money = (n: number) => <bdi>{formatMoney(n, c.currency, locale)}</bdi>;
  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-bold"><bdi>{c.name}</bdi></h1>
        {c.phone && <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="text-sm text-brand-700 hover:underline"><bdi dir="ltr">{c.phone}</bdi></a>}
      </div>
      {paid > 0 && <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{t.paid} {money(paid)}</p>}
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:order-last">
          <Card>
            <p className="text-sm text-ink-500">{t.owes}</p>
            <p className={`mt-1 text-3xl font-bold tabular-nums ${c.balance > 0 ? "text-danger-700" : "text-success-700"}`}>{money(c.balance)}</p>
            {c.balance > 0 && (
              <div className="mt-5 border-t border-sand-200 pt-5">
                <h2 className="mb-3 font-semibold">{t.payTitle}</h2>
                {c.tills.length
                  // A new balance starts a fresh form (the amount typed belongs to the previous payment).
                  ? <PayForm key={c.balance} t={t} pos={dict.pos} locale={locale} customer={c.id} balance={c.balance} tills={c.tills} />
                  : <p className="text-sm text-ink-500">{t.noTill} <Link href={`/${locale}/pos`} className="text-brand-700 hover:underline">{dict.pos.open}</Link></p>}
              </div>
            )}
          </Card>
        </div>
        <Card className="h-fit xl:col-span-2">
          <h2 className="mb-3 font-semibold">{t.history}</h2>
          {c.entries.length === 0 ? <p className="text-sm text-ink-500">{t.noHistory}</p> : (
            <ul className="flex flex-col divide-y divide-sand-100 text-sm">
              {c.entries.map((e, i) => (
                <li key={i} className="flex items-start justify-between gap-3 py-3">
                  <span>
                    <Badge tone={tone[e.kind]}>{t.kinds[e.kind]}</Badge>{" "}
                    {e.order_id ? <Link href={`/${locale}/pos/ticket/${e.order_id}`} className="font-medium text-brand-700 hover:underline"><bdi>{e.ref}</bdi></Link>
                      : e.invoice_id ? <Link href={`/${locale}/invoices/${e.invoice_id}`} className="font-medium text-brand-700 hover:underline"><bdi>{e.ref}</bdi></Link>
                        : e.kind !== "payment" && <bdi>{e.ref}</bdi>}
                    {e.products && <span className="block pt-1 text-ink-700">{e.products}</span>}
                    <span className="block pt-0.5 text-xs text-ink-500">{formatDateTime(e.date, locale)}</span>
                  </span>
                  <span className={`whitespace-nowrap font-semibold tabular-nums ${e.amount < 0 ? "text-success-700" : ""}`}><bdi dir="ltr">{e.amount < 0 ? "−" : "+"}</bdi> {money(Math.abs(e.amount))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
