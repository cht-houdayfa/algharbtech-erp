import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney, formatDateTime } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getFamily } from "@/lib/school";
import { paymentTone } from "@/lib/school-query";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, RemindedNote, str, type Search } from "../../common";
import { ChequeBadge } from "../../cheques/common";
import { PlanForm } from "../../cheques/forms";
import { GuardiansCard } from "../guardians-card";
import { OwedTable } from "../owed";
import { PaymentList } from "../payment-list";
import { PayForm } from "../pay-form";
import { ParentAccess } from "../parent-access";
import { Promises } from "../promises";
import { RemindForm } from "../remind-form";
import { WhatsappRemind } from "../whatsapp-remind";

type Params = Promise<{ id: string }>;

export default async function FamilyPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/families">
      <SchoolTabs dict={dict} locale={locale} active="families" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const id = Number((await params).id);
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getFamily(locale, key, id));
  if ("denied" in res) return res.denied;
  const f = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, f.currency, locale)}</bdi>;
  const receipts = str(sp.receipts).split(",").filter((r) => /^\d+$/.test(r));
  return (
    <>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{f.name}</h1>
        <div className="flex flex-wrap gap-2">
          <a href={`/${locale}/school/statement/${f.id}`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.families.statement}</a>
          <Link href={`/${locale}/school/students/new?family=${f.id}`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.families.addChild}</Link>
          <Link href={`/${locale}/school/messages/${f.id}`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.messages.writeFamily}</Link>
        </div>
      </div>
      <p className="mb-6 text-sm text-ink-500">{[f.phone, f.email].filter(Boolean).map((x) => <span key={x} dir="ltr" className="me-3 inline-block">{x}</span>)}</p>
      <DoneNote t={t} done={sp.done} extra={receipts.length > 0 && (
        <span className="ms-2">{receipts.map((r, i) => <a key={r} href={`/${locale}/school/receipt/${r}`} className="me-2 font-semibold underline">{t.pay.receipt}{receipts.length > 1 ? ` ${i + 1}` : ""}</a>)}</span>
      )} />
      <RemindedNote t={t} sp={sp} />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card><p className="text-xs text-ink-500">{t.families.balance}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${f.balance > 0 ? "" : "text-success-700"}`}>{money(f.balance)}</p></Card>
            <Card><p className="text-xs text-ink-500">{t.families.overdue}</p><p className={`mt-1 text-2xl font-bold tabular-nums ${f.overdue > 0 ? "text-danger-700" : ""}`}>{money(f.overdue)}</p></Card>
            <Card><p className="text-xs text-ink-500">{t.families.children}</p><p className="mt-1 text-2xl font-bold tabular-nums">{f.children.filter((c) => c.state === "enrolled").length}</p></Card>
          </div>
          {f.guardians && <GuardiansCard key={JSON.stringify([f.name, f.phone, f.email, f.lang, f.guardians])} t={t} locale={locale} family={f.id} person={{ name: f.name, phone: f.phone, email: f.email, lang: f.lang }} guardians={f.guardians} />}
          <Card>
            <h2 className="mb-3 font-semibold">{t.families.children}</h2>
            <ul className="divide-y divide-sand-100">
              {f.children.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span><Link href={`/${locale}/school/students/${c.id}`} className="font-semibold text-brand-700 hover:underline">{c.name}</Link>
                    <span className="text-ink-500"> · {c.class_name ? <bdi>{c.class_name}</bdi> : t.students.noClass}</span></span>
                  <span className="flex flex-wrap gap-1">
                    {c.state === "left" && <Badge tone="neutral">{t.students.state.left}</Badge>}
                    {c.transport && <Badge tone="brand">{t.fees.transport}</Badge>}
                    {c.canteen && <Badge tone="brand">{t.fees.canteen}</Badge>}
                    {c.scholarship > 0 && <Badge tone="success">{t.students.scholarshipBadge.replace("{n}", String(c.scholarship))}</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          {(f.owed ?? []).length > 0 && (
            <Card>
              <h2 className="font-semibold">{t.pay.owedTitle}</h2>
              <p className="mb-3 mt-1 text-xs text-ink-500">{t.pay.owedHelp}</p>
              <OwedTable t={t} owed={f.owed!} money={money} />
            </Card>
          )}
          <Card>
            <h2 className="mb-3 font-semibold">{t.families.invoices}</h2>
            {f.invoices.length === 0 ? <p className="text-sm text-ink-500">{t.billing.noInvoices}</p> : (
              <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 text-start font-medium">{t.billing.invoice}</th>
                    <th className="hidden py-2 ps-3 text-start font-medium sm:table-cell">{t.families.date}</th>
                    <th className="py-2 ps-3 text-end font-medium">{t.billing.amount}</th>
                    <th className="py-2 ps-3 text-end font-medium">{t.billing.residual}</th>
                    <th className="hidden py-2 ps-3 text-start font-medium sm:table-cell">{t.billing.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {f.invoices.map((i) => (
                    <tr key={i.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-2"><Link href={`/${locale}/invoices/${i.id}`} className="text-brand-700 hover:underline"><bdi>{i.name}</bdi></Link>
                        {i.origin && <span className="block text-xs text-ink-500">{i.origin}</span>}
                        {i.refund && i.original && <span className="block text-xs text-ink-500">{dict.credit.corrects} <bdi>{i.original}</bdi>{i.reason && <> · {i.reason}</>}</span>}
                        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-500 sm:hidden"><bdi>{formatDate(i.date, locale)}</bdi><Badge tone={paymentTone(i.payment_state)}>{t.paymentStates[i.payment_state as keyof typeof t.paymentStates] ?? i.payment_state}</Badge></span></td>
                      <td className="hidden whitespace-nowrap py-2 ps-3 sm:table-cell"><bdi>{formatDate(i.date, locale)}</bdi></td>
                      <td className="whitespace-nowrap py-2 ps-3 text-end tabular-nums">{money(i.refund ? -i.total : i.total)}</td>
                      <td className="whitespace-nowrap py-2 ps-3 text-end tabular-nums">{money(i.residual)}</td>
                      <td className="hidden py-2 ps-3 sm:table-cell"><Badge tone={paymentTone(i.payment_state)}>{t.paymentStates[i.payment_state as keyof typeof t.paymentStates] ?? i.payment_state}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">{t.families.payments}</h2>
            {f.payments.length === 0 ? <p className="text-sm text-ink-500">{t.families.noPayments}</p> : (
              <PaymentList rows={f.payments} currency={f.currency} locale={locale} receiptBase={`/${locale}/school/receipt`} receiptLabel={t.pay.receipt} />
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <Card className="h-fit">
            <h2 className="mb-3 font-semibold">{t.pay.title}</h2>
            <PayForm t={t} locale={locale} family={f.id} balance={f.balance} journals={f.journals} owed={f.owed ?? []} />
          </Card>
          {f.plan && f.plan_settings && (
            <Card className="h-fit">
              <h2 className="mb-1 font-semibold">{t.plans.familyTitle} · <bdi>{f.plan.year.name}</bdi></h2>
              <p className="mb-3 text-xs text-ink-500">{t.plans.familyHelp}</p>
              <PlanForm t={t} locale={locale} partner={f.id} year={f.plan.year.id} frequency={f.plan.frequency} note={f.plan.note}
                settings={f.plan_settings} back={`/${locale}/school/families/${f.id}`} />
              {f.plan.frequency !== "monthly" && (
                <ul className="mt-4 divide-y divide-sand-100 text-sm">
                  {f.plan.schedule.map((p) => {
                    const inv = p.invoices[0];
                    return (
                      <li key={p.start} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span><bdi>{formatDate(p.start, locale)}</bdi> – <bdi>{formatDate(p.end, locale)}</bdi>
                          <span className="block text-xs text-ink-500">{t.plans.dueBy.replace("{date}", formatDate(p.due, locale))}</span></span>
                        {inv ? <Badge tone={paymentTone(inv.payment_state)}>{t.paymentStates[inv.payment_state as keyof typeof t.paymentStates] ?? inv.payment_state}</Badge>
                          : <Badge tone="neutral">{t.plans.notBilled}</Badge>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}
          <Card className="h-fit">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{t.cheques.title}</h2>
              <Link href={`/${locale}/school/cheques/new?family=${f.id}`} className="text-sm font-semibold text-brand-700 hover:underline">{t.cheques.add}</Link>
            </div>
            {(f.cheques ?? []).length === 0 ? <p className="text-sm text-ink-500">{t.cheques.noneFamily}</p> : (
              <ul className="divide-y divide-sand-100 text-sm">
                {f.cheques!.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span><Link href={`/${locale}/school/cheques/${c.id}`} className="font-medium hover:underline">{c.bank} <bdi dir="ltr">{c.number}</bdi></Link>
                      <span className="block text-xs text-ink-500"><bdi>{formatDate(c.due_date, locale)}</bdi> · {money(c.amount)}</span></span>
                    <ChequeBadge dict={dict} cheque={c} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <div id="remind" className="scroll-mt-4">
          <Card className="h-fit">
            <h2 className="mb-1 font-semibold">{t.remind.title}</h2>
            <p className="mb-3 text-xs text-ink-500">{t.remind.help}</p>
            {f.reminded_on && <p className="mb-3 text-xs text-ink-500">{t.remind.last} <bdi>{formatDate(f.reminded_on, locale)}</bdi></p>}
            {f.overdue > 0 ? <RemindForm t={t} locale={locale} family={f.id} recent={f.reminded_on !== null} /> : <p className="text-sm text-ink-500">{t.remind.nothing}</p>}
            {f.reminder_text && <WhatsappRemind t={t.remind} locale={locale} family={f.id} phone={f.reminder_phone ?? f.phone} text={f.reminder_text} />}
            {(f.reminders ?? []).length > 0 && (
              <div className="mt-3 border-t border-sand-100 pt-3">
                <h3 className="text-xs font-semibold text-ink-500">{t.remind.history}</h3>
                <ul className="mt-1 divide-y divide-sand-100 text-xs">
                  {f.reminders!.map((r, i) => (
                    <li key={i} className="flex justify-between gap-3 py-1.5">
                      <span><bdi>{formatDateTime(r.date, locale)}</bdi> · {t.remind.channels[r.channel]}<span className="block text-ink-500">{r.by}</span></span>
                      <span className="whitespace-nowrap tabular-nums">{money(r.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          </div>
          {(f.overdue > 0 || (f.promises ?? []).length > 0) && (
            <Card className="h-fit">
              <h2 className="mb-1 font-semibold">{t.promise.title}</h2>
              <p className="mb-3 text-xs text-ink-500">{t.promise.help}</p>
              <Promises t={t} locale={locale} family={f.id} overdue={f.overdue} currency={f.currency} rows={f.promises ?? []} />
            </Card>
          )}
          {f.parent && (
            <Card className="h-fit">
              <h2 className="mb-1 font-semibold">{t.parentAccess.title}</h2>
              <p className="mb-3 text-xs text-ink-500">{t.parentAccess.help}</p>
              <ParentAccess t={t} s={dict.share} locale={locale} family={f.id} email={f.email} phone={f.phone} name={f.name} access={f.parent} />
              <div className="mt-4 border-t border-sand-100 pt-3">
                <h3 className="mb-2 text-sm font-semibold">{t.parentAccess.second}{f.parent2 && <> · <span className="font-normal">{f.parent2.name}</span></>}</h3>
                {f.parent2 && <p className="mb-2 text-xs text-ink-500">{t.parentAccess.secondHelp}</p>}
                {f.parent2
                  ? <ParentAccess key={f.parent2.email} t={t} s={dict.share} locale={locale} family={f.id} email={f.parent2.email} phone={f.parent2.phone} name={f.parent2.name} access={f.parent2} second />
                  : <p className="text-xs text-ink-500">{t.parentAccess.noSecond}</p>}
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
