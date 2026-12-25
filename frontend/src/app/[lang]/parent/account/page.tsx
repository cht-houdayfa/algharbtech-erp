import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getCardStatus, getParentAccount, type CardStatus } from "@/lib/parent";
import { paymentTone } from "@/lib/school-query";
import { Refresh } from "../../pay/[id]/refresh";
import { CardButton } from "../card-button";
import { PaymentList } from "../../school/families/payment-list";
import { OwedCard } from "./split-card";
import { load, parentSession } from "../common";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AccountPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="account" path="/account">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Account dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

async function Account({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  const s = dict.school;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{s.needOdoo}</p></Card>;
  const sp = await searchParams;
  const { key } = await parentSession(locale);
  const invoiceId = typeof sp.invoice === "string" && /^\d{1,9}$/.test(sp.invoice) ? Number(sp.invoice) : null;
  const res = await load(locale, t.noAccess, () => Promise.all([
    getParentAccount(locale, key),
    invoiceId && sp.card ? getCardStatus(locale, key, invoiceId).catch(() => null) : Promise.resolve(null),
  ]));
  if ("denied" in res) return res.denied;
  const [a, status] = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, a.currency, locale)}</bdi>;
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t.accountTitle}</h1>
          <p className="mt-1 text-sm text-ink-500">{a.card ? t.accountIntroCard : t.accountIntro}</p>
        </div>
        <a href={`/${locale}/parent/statement`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{s.families.statement}</a>
      </div>
      {status && <CardNote t={t} status={status} back={sp.card === "ok"} />}
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <Card><p className="text-xs text-ink-500">{t.balance}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${a.balance > 0 ? "" : "text-success-700"}`}>{money(a.balance)}</p></Card>
        <Card><p className="text-xs text-ink-500">{t.overdue}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${a.overdue > 0 ? "text-danger-700" : ""}`}>{money(a.overdue)}</p></Card>
      </div>
      {(a.owed ?? []).length > 0 && (
        <Card className="mb-6">
          <h2 className="font-semibold">{t.owed.title}</h2>
          <p className="mb-2 mt-1 text-xs text-ink-500">{a.card ? t.owed.helpCard : t.owed.help}</p>
          <OwedCard t={t} s={s} locale={locale} owed={a.owed!} currency={a.currency} card={a.card} />
        </Card>
      )}
      <Card className="mb-6">
        <h2 className="mb-3 font-semibold">{s.families.invoices}</h2>
        {a.invoices.length === 0 ? <p className="text-sm text-ink-500">{s.billing.noInvoices}</p> : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 text-start font-medium">{s.billing.invoice}</th>
                  <th className="hidden py-2 ps-3 text-start font-medium sm:table-cell">{t.due}</th>
                  <th className="py-2 ps-3 text-end font-medium">{s.billing.amount}</th>
                  <th className="py-2 ps-3 text-end font-medium">{s.billing.residual}</th>
                  <th className="hidden py-2 ps-4 text-end font-medium sm:table-cell"><span className="sr-only">{s.billing.status}</span></th>
                </tr>
              </thead>
              <tbody>
                {a.invoices.map((i) => {
                  const action = (
                    <>
                      {!i.refund && i.residual > 0 && a.card
                        ? <CardButton t={t} invoiceId={i.id} lang={locale} label={t.payCard} />
                        : <Badge tone={paymentTone(i.payment_state)}>{s.paymentStates[i.payment_state as keyof typeof s.paymentStates] ?? i.payment_state}</Badge>}
                      {i.pending_card && <span className="mt-1 block text-xs text-warning-700">{t.cardPending}</span>}
                    </>
                  );
                  return (
                  <tr key={i.id} className="border-b border-sand-100 last:border-0">
                    <td className="py-2.5"><bdi className="font-medium">{i.name}</bdi>{i.origin && <span className="block text-xs text-ink-500">{i.origin}</span>}
                      {i.refund && i.original && <span className="block text-xs text-ink-500">{dict.credit.corrects} <bdi>{i.original}</bdi>{i.reason && <> · {i.reason}</>}</span>}
                      {i.refund && <a href={`/${locale}/parent/credit-note/${i.id}?doc=${locale}`} className="block text-xs text-brand-700 hover:underline">{dict.credit.download}</a>}
                      <span className="mt-1 flex flex-wrap items-center gap-2 sm:hidden">
                        {i.due && <bdi className={`text-xs ${i.late ? "text-danger-700" : "text-ink-500"}`}>{formatDate(i.due, locale)}</bdi>}{action}</span></td>
                    <td className={`hidden whitespace-nowrap py-2.5 ps-3 sm:table-cell ${i.late ? "text-danger-700" : ""}`}>{i.due ? <bdi>{formatDate(i.due, locale)}</bdi> : "—"}</td>
                    <td className="whitespace-nowrap py-2.5 ps-3 text-end tabular-nums">{money(i.refund ? -i.total : i.total)}</td>
                    <td className="whitespace-nowrap py-2.5 ps-3 text-end font-semibold tabular-nums">{money(i.residual)}</td>
                    <td className="hidden py-2.5 ps-4 text-end sm:table-cell">{action}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {(a.plan?.frequency ?? "monthly") !== "monthly" && a.plan && (
        <Card className="mb-6">
          <h2 className="mb-1 font-semibold">{s.plans.frequencies[a.plan.frequency]} · <bdi>{a.plan.year.name}</bdi></h2>
          <p className="mb-3 text-xs text-ink-500">{a.plan.discount ? t.planDiscount.replace("{n}", String(a.plan.discount)) : t.planHelp}</p>
          <ul className="divide-y divide-sand-100 text-sm">
            {a.plan.schedule.map((p) => {
              const inv = p.invoices[0];
              return (
                <li key={p.start} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span><bdi>{formatDate(p.start, locale)}</bdi> – <bdi>{formatDate(p.end, locale)}</bdi>
                    <span className="block text-xs text-ink-500">{s.plans.dueBy.replace("{date}", formatDate(p.due, locale))}</span></span>
                  {inv ? <span className="flex items-center gap-2"><span className="tabular-nums">{money(inv.total)}</span>
                    <Badge tone={paymentTone(inv.payment_state)}>{s.paymentStates[inv.payment_state as keyof typeof s.paymentStates] ?? inv.payment_state}</Badge></span>
                    : <Badge tone="neutral">{s.plans.notBilled}</Badge>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {(a.cheques?.length ?? 0) > 0 && (
        <Card className="mb-6">
          <h2 className="mb-3 font-semibold">{t.chequesTitle}</h2>
          <ul className="divide-y divide-sand-100 text-sm">
            {a.cheques!.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{c.bank} <bdi dir="ltr">{c.number}</bdi>
                  <span className="block text-xs text-ink-500">{s.cheques.dated.replace("{date}", formatDate(c.due_date, locale))}</span></span>
                <span className="flex items-center gap-2"><span className="tabular-nums">{money(c.amount)}</span>
                  <Badge tone={c.open_bounce ? "danger" : c.state === "deposited" ? "success" : "neutral"}>{c.open_bounce ? t.chequeBounced : s.cheques.states[c.state]}</Badge></span>
              </li>
            ))}
          </ul>
          {a.cheques!.some((c) => c.open_bounce) && <p className="mt-3 rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{t.chequeBouncedHelp}</p>}
        </Card>
      )}
      <Card>
        <h2 className="mb-3 font-semibold">{s.families.payments}</h2>
        {a.payments.length === 0 ? <p className="text-sm text-ink-500">{s.families.noPayments}</p> : (
          <PaymentList rows={a.payments} currency={a.currency} locale={locale} receiptBase={`/${locale}/parent/receipt`} receiptLabel={s.pay.receipt} />
        )}
      </Card>
    </>
  );
}

function CardNote({ t, status, back }: { t: Dictionary["parent"]; status: CardStatus; back: boolean }) {
  if (status.state === "done" || status.paid) {
    return <p role="status" className="mb-5 rounded-xl bg-success-100 px-4 py-3 text-sm text-success-700">{t.cardDone.replace("{invoice}", status.invoice)}</p>;
  }
  if (status.state === "pending" && back) {
    return <p role="status" className="mb-5 rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{t.cardWaiting}<Refresh seconds={3} /></p>;
  }
  return <p role="alert" className="mb-5 rounded-xl bg-danger-100 px-4 py-3 text-sm text-danger-700">{t.cardFailed}</p>;
}
