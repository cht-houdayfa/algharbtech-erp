import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { getPdDeclaration, type PdDetail } from "@/lib/payment-delays";
import { requireSession } from "@/lib/session";
import { DisputeButton, DoneBanner, FileForm, PdButton } from "../pd-forms";
import { PdStateBadge, quarterLabel } from "../pd-shared";

type Params = Promise<{ id: string }>;

export default async function PaymentDelayPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/payment-delays">
      <AccountingTabs dict={dict} locale={locale} active="paymentDelays" />
      <Link href={`/${locale}/payment-delays`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.paymentDelays.back}</Link>
      <Suspense><DoneBanner t={dict.paymentDelays} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DeclarationView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

// Isolated left-to-right so "2.25 %" keeps its order inside Arabic text.
const pct = (n: number) => `⁦${Number(n.toFixed(2))} %⁩`;

async function DeclarationView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.paymentDelays;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let r: PdDetail | null;
  try {
    r = Number.isInteger(id) && id > 0 ? await getPdDeclaration(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) r = null;
    else throw e;
  }
  if (!r) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n || 0, locale)}</bdi>;
  const today = new Date().toISOString().slice(0, 10);
  const editable = r.can_edit && r.state === "computed";
  const totals: [string, number][] = [
    [t.turnoverPrevious, r.turnover_previous], [t.totalAmount, r.total_amount], [t.paidLate, r.total_paid_late],
    [t.unpaid, r.total_unpaid],
  ];

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{t.heading.replace("{quarter}", quarterLabel(t, r.year, r.quarter))}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
              <PdStateBadge t={t} state={r.state} />
              {r.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              <bdi>{r.company}</bdi>
              <span>· {formatDate(r.date_from, locale)} – {formatDate(r.date_to, locale)}</span>
              <span>· {r.state === "filed" && r.filed_date
                ? t.filedOnDate.replace("{date}", formatDate(r.filed_date, locale))
                : t.deadline.replace("{date}", formatDate(r.deadline, locale))}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {editable && <PdButton t={t} locale={locale} id={r.id} kind="recompute" label={t.recompute} variant="secondary" />}
            {r.can_edit && r.state === "filed" && (
              <PdButton t={t} locale={locale} id={r.id} kind="reopen" label={t.reopen} variant="secondary" confirm={t.reopenConfirm} />
            )}
            {r.source === "odoo" && r.state !== "draft" && (
              <>
                <a href={`/${locale}/payment-delays/${r.id}/pdf`}
                  className="inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.pdf}</a>
                <a href={`/${locale}/payment-delays/${r.id}/csv`}
                  className="inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.csv}</a>
              </>
            )}
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <dl className="text-sm">
            {totals.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-1.5">
                <dt className="text-ink-500">{label}</dt><dd className="tabular-nums">{money(value)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t-2 border-sand-300 pt-2.5 text-base font-bold">
              <dt>{t.fineToPay}</dt><dd className="tabular-nums">{money(r.total_fine)}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-3 text-sm">
            <p className={`rounded-xl px-4 py-3 ${r.declaration_required ? "bg-warning-100 text-warning-700" : "bg-sand-100 text-ink-700"}`}>
              {r.declaration_required ? t.required : t.notRequired}
            </p>
            <p className="text-xs text-ink-500">{t.rateUsed.replace("{rate}", pct(r.policy_rate))}</p>
            {editable && <FileForm t={t} locale={locale} id={r.id} today={today} />}
          </div>
        </div>
      </Card>

      <Card className="p-0">
        <h2 className="px-5 pt-5 font-semibold">{t.linesTitle}</h2>
        <p className="px-5 pb-3 text-xs text-ink-500">{t.linesHelp}</p>
        {r.lines.length === 0 ? (
          <p className="px-5 pb-10 pt-4 text-center text-sm text-ink-500">{t.noLines}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-y border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.supplier}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.billNumber}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.dueDate}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.amount}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.paidLate}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.unpaid}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.months}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.fine}</th>
                  {editable && <th className="px-4 py-3" />}
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <tr key={l.id} className="border-b border-sand-200 last:border-0 align-top">
                    <td className="px-4 py-3">
                      <bdi className="font-medium">{l.partner}</bdi>
                      {l.ice && <span className="block text-xs text-ink-500" dir="ltr">ICE {l.ice}</span>}
                      {l.disputed && <Badge tone="warning">{t.disputedBadge}</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      <bdi>{l.reference}</bdi>
                      <span className="block text-xs text-ink-500">{formatDate(l.invoice_date, locale)}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(l.due_date, locale)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(l.amount_total)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(l.paid_late)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(l.unpaid)}</td>
                    <td className="px-4 py-3 text-end tabular-nums">{l.months_late}</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">
                      {money(l.fine)}
                      {l.fine_previous > 0 && (
                        <span className="block text-xs font-normal text-ink-500">{t.alreadyDeclared.replace("{amount}", formatMAD(l.fine_previous, locale))}</span>
                      )}
                    </td>
                    {editable && (
                      <td className="px-4 py-3"><DisputeButton t={t} locale={locale} id={r.id} lineId={l.id} disputed={l.disputed} /></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">{t.disclaimer}</p>
    </div>
  );
}
