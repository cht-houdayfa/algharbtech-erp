import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getBilling } from "@/lib/school";
import { monthStart, paymentTone, shiftMonth } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { BillForm } from "./bill-form";

export default async function BillingPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/billing">
      <SchoolTabs dict={dict} locale={locale} active="billing" />
      <h1 className="text-2xl font-bold">{t.billing.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.billing.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const month = monthStart(str(sp.month)) ?? `${new Date().toISOString().slice(0, 7)}-01`;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getBilling(locale, key, month));
  if ("denied" in res) return res.denied;
  const b = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, b.currency, locale)}</bdi>;
  const label = new Intl.DateTimeFormat(locale === "ar" ? "ar-MA-u-nu-latn" : locale, { month: "long", year: "numeric" }).format(new Date(month));
  const base = `/${locale}/school/billing`;
  const billedTotal = b.invoices.reduce((s, i) => s + i.total, 0);
  const count = str(sp.count);
  return (
    <div className="flex flex-col gap-6">
      <DoneNote t={t} done={sp.done} extra={count ? <> ({t.billing.invoicesCount.replace("{n}", count)})</> : null} />
      <div className="flex items-center gap-2">
        <Link href={`${base}?month=${shiftMonth(month, -1).slice(0, 7)}`} className="rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180" aria-label={t.billing.previous}>‹</Link>
        <p className="min-w-40 text-center text-lg font-semibold">{label}</p>
        <Link href={`${base}?month=${shiftMonth(month, 1).slice(0, 7)}`} className="rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-sand-200 hover:bg-sand-100 rtl:rotate-180" aria-label={t.billing.next}>›</Link>
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{t.billing.toBill}</h2>
              {b.families.length > 0 && <p className="text-sm text-ink-500">{t.billing.total} <span className="font-semibold text-ink-900">{money(b.total)}</span></p>}
            </div>
            {b.error ? <p className="text-sm text-ink-500">{b.error}</p> : b.families.length === 0 ? <p className="text-sm text-ink-500">{t.billing.nothing}</p> : (
              <div className="flex flex-col gap-4">
                {b.families.map((f) => (
                  <div key={f.guardian_id} className="rounded-xl ring-1 ring-sand-200">
                    <div className="flex items-center justify-between gap-2 border-b border-sand-100 px-4 py-2.5">
                      <Link href={`/${locale}/school/families/${f.guardian_id}`} className="font-semibold hover:underline">{f.guardian_name}</Link>
                      <span className="font-semibold tabular-nums">{money(f.total)}</span>
                    </div>
                    <table className="w-full table-fixed text-sm">
                      <colgroup><col className="w-[38%]" /><col className="w-[22%]" /><col className="w-[22%]" /><col className="w-[18%]" /></colgroup>
                      <tbody>
                        {f.lines.map((l, i) => (
                          <tr key={i} className="border-b border-sand-100 last:border-0">
                            <td className="px-4 py-2">{l.student} <span className="text-xs text-ink-500">· <bdi>{l.class_name}</bdi></span></td>
                            <td className="py-2">{t.fees[l.kind]}{l.month && l.month !== b.month && l.kind !== "registration" && l.kind !== "insurance" && <span className="ms-1 text-xs text-ink-500">(<bdi>{l.month.slice(5, 7)}/{l.month.slice(0, 4)}</bdi>)</span>}{l.meals ? <span className="ms-1 text-xs text-ink-500">({t.canteen.mealsN.replace("{n}", String(l.meals))})</span> : null}{l.vat !== "0" && <span className="ms-1 text-xs text-ink-500">({t.billing.vat} <bdi>{l.vat} %</bdi>)</span>}</td>
                            <td className="py-2 text-end tabular-nums text-ink-500">{l.discount ? <>{money(l.amount)} <bdi>−{l.discount} %</bdi></> : ""}</td>
                            <td className="whitespace-nowrap px-4 py-2 text-end tabular-nums">{money(l.net)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{t.billing.billed}</h2>
              {b.invoices.length > 0 && <p className="text-sm text-ink-500">{t.billing.total} <span className="font-semibold text-ink-900">{money(billedTotal)}</span></p>}
            </div>
            {b.invoices.length === 0 ? <p className="text-sm text-ink-500">{t.billing.noInvoices}</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 text-start font-medium">{t.billing.invoice}</th>
                    <th className="py-2 text-start font-medium">{t.billing.family}</th>
                    <th className="py-2 text-end font-medium">{t.billing.amount}</th>
                    <th className="py-2 text-end font-medium">{t.billing.residual}</th>
                    <th className="py-2 ps-4 text-start font-medium">{t.billing.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {b.invoices.map((i) => (
                    <tr key={i.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-2"><Link href={`/${locale}/invoices/${i.id}`} className="text-brand-700 hover:underline"><bdi>{i.name}</bdi></Link></td>
                      <td className="py-2"><Link href={`/${locale}/school/families/${i.partner_id}`} className="hover:underline">{i.partner}</Link></td>
                      <td className="py-2 text-end tabular-nums">{money(i.total)}</td>
                      <td className="py-2 text-end tabular-nums">{money(i.residual)}</td>
                      <td className="py-2 ps-4"><Badge tone={paymentTone(i.payment_state)}>{t.paymentStates[i.payment_state as keyof typeof t.paymentStates] ?? i.payment_state}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
        </div>
        <Card className="h-fit">
          <h2 className="mb-2 font-semibold">{t.billing.post}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.billing.postHelp}</p>
          {b.families.length > 0 ? <BillForm t={t} locale={locale} month={month} families={b.families.length} /> : <p className="text-sm font-semibold text-success-700">{t.billing.nothing}</p>}
        </Card>
      </div>
    </div>
  );
}
