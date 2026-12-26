import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getIsReturn, type IsDetail } from "@/lib/corporate-tax";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DoneBanner, IsButton, PrepareForm, SettingsForm } from "../is-forms";
import { IsStateBadge } from "../is-shared";

type Params = Promise<{ id: string }>;

export default async function CorporateTaxReturnPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/corporate-tax">
      <AccountingTabs dict={dict} locale={locale} active="corporateTax" />
      <Link href={`/${locale}/corporate-tax`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.corporateTax.back}</Link>
      <Suspense><DoneBanner t={dict.corporateTax} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <ReturnView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

// Isolated left-to-right so "20 %" keeps its order inside Arabic text.
const pct = (n: number) => `\u2066${Number(n.toFixed(2))} %\u2069`;

async function ReturnView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.corporateTax;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let r: IsDetail | null;
  try {
    r = Number.isInteger(id) && id > 0 ? await getIsReturn(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) r = null;
    else throw e;
  }
  if (!r) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n || 0, locale)}</bdi>;
  const editable = r.can_edit && r.state !== "posted";
  const steps: [string, number, "sub" | "total" | "line"][] = [
    [t.accountingResult, r.accounting_result, "line"],
    [t.reintegrations, r.reintegrations, "line"],
    [t.deductionsLabel, -r.deductions, "line"],
    [t.lossesCarried, -r.losses_carried, "line"],
    [r.tax_loss ? t.taxLoss : t.taxableProfit, r.tax_loss ? -r.tax_loss : r.taxable_profit, "sub"],
    [t.isAt.replace("{rate}", pct(r.is_rate)), r.is_amount, "line"],
    [t.cmOn.replace("{base}", formatMAD(r.turnover_base, locale)), r.cm_amount, "line"],
    [r.cm_applies ? t.taxDueCm : t.taxDueIs, r.tax_due, "sub"],
    [t.cssAt.replace("{rate}", pct(r.css_rate)), r.css_amount, "line"],
    [t.instalmentsPaid, -r.instalments_paid, "line"],
  ];

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold">{t.heading.replace("{year}", String(r.year))}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
                <IsStateBadge t={t} state={r.state} />
                {r.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
                <bdi>{r.company}</bdi>
                <span>· {t.deadline.replace("{date}", formatDate(r.deadline, locale))}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {r.can_edit && r.state !== "posted" && (
                <PrepareForm t={t} locale={locale} closings={[{ value: r.date_to, label: "" }]} selected={r.date_to} label={t.recompute} variant="secondary" />
              )}
              {r.can_edit && r.state === "computed" && (
                <IsButton t={t} locale={locale} id={r.id} kind="post" label={t.post} confirm={t.postConfirm} />
              )}
              {r.can_edit && r.state === "posted" && (
                <IsButton t={t} locale={locale} id={r.id} kind="reset" label={t.reset} variant="secondary" confirm={t.resetConfirm} />
              )}
              {r.source === "odoo" && r.state !== "draft" && (
                <a href={`/${locale}/corporate-tax/${r.id}/pdf`}
                  className="inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.pdf}</a>
              )}
            </div>
          </div>
          <dl className="max-w-xl text-sm">
            {steps.map(([label, value, kind]) => (
              <div key={label} className={`flex justify-between gap-4 py-1.5 ${kind === "sub" ? "border-t border-sand-200 font-semibold" : ""}`}>
                <dt className={kind === "sub" ? "" : "text-ink-500"}>{label}</dt><dd className="tabular-nums">{money(value)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t-2 border-sand-300 pt-2.5 text-base font-bold">
              <dt>{r.balance < 0 ? t.credit : t.toPay}</dt>
              <dd className={`tabular-nums ${r.balance < 0 ? "text-success-700" : ""}`}>{money(r.balance < 0 ? -r.balance : r.total_to_pay)}</dd>
            </div>
          </dl>
          {r.balance < 0 && <p className="mt-3 text-xs text-ink-500">{t.creditHelp}</p>}
          {r.move && (
            <p className="mt-5 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">{t.bookedIn.replace("{move}", r.move)}</p>
          )}
        </Card>

        {editable && (
          <Card>
            <h2 className="mb-4 font-semibold">{t.settingsTitle}</h2>
            <SettingsForm t={t} locale={locale} id={r.id} initial={r} />
          </Card>
        )}
        {!editable && r.adjustments.length > 0 && (
          <Card>
            <h2 className="mb-3 font-semibold">{t.adjustmentsTitle}</h2>
            <ul className="text-sm">
              {r.adjustments.map((a) => (
                <li key={a.id} className="flex justify-between gap-4 border-t border-sand-200 py-2 first:border-0">
                  <span><Badge tone={a.kind === "add" ? "warning" : "brand"}>{a.kind === "add" ? t.add : t.deduct}</Badge> <bdi>{a.name}</bdi></span>
                  <span className="tabular-nums">{money(a.amount)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-1 font-semibold">{t.instalmentsTitle.replace("{year}", String(r.year + 1))}</h2>
          <p className="mb-3 text-xs text-ink-500">{t.instalmentsNextHelp}</p>
          {r.instalments.length === 0 ? <p className="text-sm text-ink-500">{t.noInstalments}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>
                  {r.instalments.map((i) => (
                    <tr key={i.sequence} className="border-t border-sand-200 first:border-0">
                      <td className="py-2">{t.instalmentN.replace("{n}", String(i.sequence))}</td>
                      <td className="py-2 text-ink-500">{formatDate(i.date_due, locale)}</td>
                      <td className="py-2 text-end font-semibold tabular-nums">{money(i.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <p className="text-xs text-ink-500">{t.disclaimer}</p>
      </div>
    </div>
  );
}
