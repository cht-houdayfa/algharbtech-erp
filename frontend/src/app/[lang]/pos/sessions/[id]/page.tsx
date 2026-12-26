import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { sessionDetail } from "@/lib/pos";
import { requireSession } from "@/lib/session";
import { PrintButton } from "../../print-button";
import { stateTone } from "../../state-tone";
import { CashMoveForm } from "./cash-move-form";
import { CloseForm } from "./close-form";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function SessionPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="pos" path="/pos">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Data dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Data({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.pos;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !odooConfigured()) notFound();
  const session = await requireSession(locale);
  let s;
  try {
    s = await sessionDetail(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
  const money = (n: number) => formatMoney(n, s.currency, locale);
  const sp = await searchParams;
  const closed = sp.closed === "1";
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/${locale}/pos`} className="text-sm text-brand-700 hover:underline print:hidden">{t.allRegisters}</Link>
          <h1 className="flex items-center gap-3 text-2xl font-bold">{t.zTitle} <bdi>{s.name}</bdi> <Badge tone={stateTone[s.state]}>{t.states[s.state]}</Badge></h1>
          <p className="text-sm text-ink-500">{s.company} · {s.register} · {s.warehouse} · {s.user}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <PrintButton label={t.print} />
          {s.state === "open" && <Link href={`/${locale}/pos/${s.id}`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t.sell}</Link>}
        </div>
      </div>
      {closed && <p className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">{t.closedDone}</p>}
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <div className="grid gap-4 sm:grid-cols-3">
            {[[t.orders, String(s.orders)], [t.totalTtc, money(s.total)], [t.vatAmount, money(s.tax)]].map(([label, value]) => (
              <Card key={label}><p className="text-sm text-ink-500">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums"><bdi>{value}</bdi></p></Card>
            ))}
          </div>
          <Card>
            <h2 className="mb-3 font-semibold">{t.byMethod}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>
                  {s.methods.map((m) => (
                    <tr key={m.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-2">{m.type === "cash" ? t.cash : m.type === "pay_later" ? t.credit.method : m.name}</td>
                      <td className="py-2 text-ink-500">{t.payments.replace("{n}", String(m.count))}</td>
                      <td className="py-2 text-end font-medium tabular-nums"><bdi>{money(m.amount)}</bdi></td>
                    </tr>
                  ))}
                  {s.methods.length === 0 && <tr><td className="py-2 text-ink-500">{t.noSales}</td></tr>}
                </tbody>
              </table>
            </div>
            {s.taxes.some((x) => x.amount !== 0) && <>
              <h2 className="mb-2 mt-6 font-semibold">{t.vatTitle}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-ink-500"><tr className="border-b border-sand-200"><th className="py-2 text-start font-medium">{t.vat}</th><th className="py-2 text-end font-medium">{t.base}</th><th className="py-2 text-end font-medium">{t.vatAmount}</th></tr></thead>
                  <tbody>
                    {s.taxes.map((x) => (
                      <tr key={x.rate} className="border-b border-sand-100 last:border-0"><td className="py-2">{formatQty(x.rate, locale)}%</td><td className="py-2 text-end tabular-nums"><bdi>{money(x.base)}</bdi></td><td className="py-2 text-end tabular-nums"><bdi>{money(x.amount)}</bdi></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>}
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{t.salesList}</h2>
            {s.list.length === 0 ? <p className="text-sm text-ink-500">{t.noSales}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <tbody>
                    {s.list.map((o) => (
                      <tr key={o.id} className="border-b border-sand-100 last:border-0">
                        <td className="py-2 pe-4">
                          <Link href={`/${locale}/pos/ticket/${o.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{o.name}</bdi></Link>
                          {o.refund && <span className="ms-2"><Badge tone="danger">{t.refundBadge}</Badge></span>}
                          {(o.customer || o.invoice) && <span className="block text-xs text-ink-500">{[o.customer, o.invoice].filter(Boolean).join(" · ")}</span>}
                        </td>
                        <td className="py-2 pe-4 text-ink-500">{formatDateTime(o.date, locale)}</td>
                        <td className="py-2 pe-4">{o.methods}</td>
                        <td className="py-2 text-end tabular-nums"><bdi>{money(o.total)}</bdi></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">{t.cashTitle}</h2>
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">{t.openingCash}</dt><dd className="tabular-nums"><bdi>{money(s.opening_cash)}</bdi></dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">{t.cashExpected}</dt><dd className="font-semibold tabular-nums"><bdi>{money(s.cash_expected)}</bdi></dd></div>
            {s.cash_counted !== false && <div className="flex justify-between"><dt className="text-ink-500">{t.cashCounted}</dt><dd className="tabular-nums"><bdi>{money(s.cash_counted)}</bdi></dd></div>}
            {s.cash_difference !== false && <div className="flex justify-between"><dt className="text-ink-500">{t.difference}</dt><dd className={`font-semibold tabular-nums ${s.cash_difference ? "text-danger-700" : "text-success-700"}`}><bdi>{money(s.cash_difference)}</bdi></dd></div>}
            {s.cash_moves.map((m) => (
              <div key={m.id} className="flex justify-between gap-2"><dt className="text-ink-500">{m.amount > 0 ? t.moveKinds.in : t.moveKinds.out} · {m.reason}</dt><dd className="tabular-nums"><bdi>{money(m.amount)}</bdi></dd></div>
            ))}
            {s.debt_payments.map((p) => (
              <div key={`d${p.id}`} className="flex justify-between gap-2"><dt className="text-ink-500">{t.credit.paidBack} · {p.customer} ({p.type === "cash" ? t.cash : p.method})</dt><dd className="tabular-nums"><bdi>{money(p.amount)}</bdi></dd></div>
            ))}
            {s.start && <div className="flex justify-between"><dt className="text-ink-500">{t.since}</dt><dd>{formatDateTime(s.start, locale)}</dd></div>}
            {s.stop && <div className="flex justify-between"><dt className="text-ink-500">{t.closedAt}</dt><dd>{formatDateTime(s.stop, locale)}</dd></div>}
          </dl>
          {s.state === "open" && <div className="mt-5 print:hidden"><CashMoveForm t={t} locale={locale} session={s.id} /></div>}
          {s.state === "open" && <div className="mt-5 print:hidden"><CloseForm t={t} locale={locale} session={s.id} expected={s.cash_expected} /></div>}
        </Card>
      </div>
    </>
  );
}
