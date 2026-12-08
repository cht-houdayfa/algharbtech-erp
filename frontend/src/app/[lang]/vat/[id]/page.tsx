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
import { requireSession } from "@/lib/session";
import { getVatReturn, type VatDetail } from "@/lib/vat";
import { CorrectionsForm, DoneBanner, ReturnButton } from "../vat-forms";
import { periodLabel, StateBadge } from "../vat-shared";

type Params = Promise<{ id: string }>;

export default async function VatReturnPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/vat">
      <AccountingTabs dict={dict} locale={locale} active="vat" />
      <Link href={`/${locale}/vat`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.vat.back}</Link>
      <Suspense><DoneBanner t={dict.vat} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <ReturnView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function ReturnView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.vat;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let ret: VatDetail | null;
  try {
    ret = Number.isInteger(id) && id > 0 ? await getVatReturn(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) ret = null;
    else throw e;
  }
  if (!ret) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const quarterly = ret.periodicity === "quarterly";
  const date = (d: string | false) => (d ? formatDate(d, locale) : "—");
  const editable = ret.can_edit && ret.state !== "done";
  const summary: [string, number, string?][] = [
    [t.collected, ret.collected],
    [t.deductibleProrata.replace("{p}", String(ret.prorata)), -(ret.deductible * ret.prorata) / 100 || 0],
    [t.previousCredit, -ret.previous_credit || 0],
  ];

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold capitalize">{periodLabel(ret.year, ret.period, quarterly, locale, t)}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
                <StateBadge t={t} state={ret.state} />
                {ret.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
                <span>{t.regimes[ret.regime]}</span>
                <span>· {t.deadline.replace("{date}", date(ret.deadline))}</span>
              </p>
            </div>
            {ret.can_edit && (
              <div className="flex flex-wrap items-start gap-2">
                {ret.state !== "done" && <ReturnButton t={t} locale={locale} id={ret.id} kind="recompute" label={t.recompute} variant="secondary" />}
                {ret.state !== "draft" && ret.deductions.length > 0 && (
                  <ReturnButton t={t} locale={locale} id={ret.id} kind="export" label={ret.has_edi ? t.exportAgain : t.export} variant="secondary" />
                )}
                {ret.state === "computed" && (
                  <ReturnButton t={t} locale={locale} id={ret.id} kind="file" label={t.markFiled} confirm={t.fileConfirm} />
                )}
                {ret.state === "done" && <ReturnButton t={t} locale={locale} id={ret.id} kind="reopen" label={t.reopen} variant="secondary" />}
              </div>
            )}
          </div>
          <dl className="max-w-md text-sm">
            {summary.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-1.5">
                <dt className="text-ink-500">{label}</dt><dd className="tabular-nums">{money(value)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t border-sand-200 pt-2.5 text-base font-bold">
              <dt>{ret.credit > 0 ? t.creditCarried : t.vatDue}</dt>
              <dd className={`tabular-nums ${ret.credit > 0 ? "text-success-700" : ""}`}>{money(ret.credit > 0 ? ret.credit : ret.due)}</dd>
            </div>
          </dl>
          {ret.has_edi && ret.source === "odoo" && (
            <p className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">
              <a href={`/${locale}/vat/${ret.id}/edi`} className="font-semibold underline"><bdi dir="ltr">{ret.edi_filename}</bdi></a>
              <span>{t.ediHelp}</span>
            </p>
          )}
        </Card>

        {ret.missing_ids.length > 0 && (
          <p className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">{t.missingIds.replace("{names}", ret.missing_ids.join("، "))}</p>
        )}

        <Card className="p-0">
          <h2 className="px-5 pt-5 font-semibold">{t.deductionsTitle.replace("{n}", String(ret.deductions.length))}</h2>
          <p className="px-5 pb-3 text-xs text-ink-500">{t.deductionsHelp}</p>
          {ret.deductions.length === 0 ? (
            <p className="px-5 pb-8 text-center text-sm text-ink-500">{t.noDeductions}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-500">
                  <tr className="border-y border-sand-200">
                    <th className="px-4 py-2.5 text-start font-medium">{t.supplier}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{t.invoice}</th>
                    <th className="px-4 py-2.5 text-start font-medium">{t.paid}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t.rate}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t.base}</th>
                    <th className="px-4 py-2.5 text-end font-medium">{t.tax}</th>
                  </tr>
                </thead>
                <tbody>
                  {ret.deductions.map((d) => (
                    <tr key={d.id} className="border-b border-sand-200 last:border-0">
                      <td className="px-4 py-2.5">
                        <bdi className="font-medium">{d.supplier}</bdi>
                        <span className="block text-xs text-ink-500" dir="ltr">
                          {d.if || d.ice ? [d.if && `IF ${d.if}`, d.ice && `ICE ${d.ice}`].filter(Boolean).join(" · ") : <span className="text-danger-700">{t.noId}</span>}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5"><bdi>{d.number}</bdi><span className="block text-xs text-ink-500">{date(d.invoice_date)}</span></td>
                      <td className="whitespace-nowrap px-4 py-2.5">{date(d.payment_date)}<span className="block text-xs text-ink-500">{t.modes[d.mode]}</span></td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{d.rate} %</td>
                      <td className="px-4 py-2.5 text-end tabular-nums">{money(d.base)}</td>
                      <td className="px-4 py-2.5 text-end font-semibold tabular-nums">{money(d.tax)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-3 font-semibold">{t.collectedTitle}</h2>
          {ret.collected_lines.length === 0 ? <p className="text-sm text-ink-500">{t.noSales}</p> : (
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500"><tr>
                <th className="pb-2 text-start font-medium">{t.rate}</th>
                <th className="pb-2 text-end font-medium">{t.base}</th>
                <th className="pb-2 text-end font-medium">{t.tax}</th>
              </tr></thead>
              <tbody>
                {ret.collected_lines.map((l) => (
                  <tr key={l.rate} className="border-t border-sand-200">
                    <td className="py-2 tabular-nums">{l.rate} %</td>
                    <td className="py-2 text-end tabular-nums">{money(l.base)}</td>
                    <td className="py-2 text-end font-semibold tabular-nums">{money(l.tax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-xs text-ink-500">{ret.regime === "cash" ? t.collectedCashHelp : t.collectedAccrualHelp}</p>
        </Card>
        {editable && (
          <Card>
            <h2 className="mb-3 font-semibold">{t.corrections}</h2>
            <CorrectionsForm t={t} locale={locale} id={ret.id} previousCredit={ret.previous_credit} prorata={ret.prorata} />
          </Card>
        )}
        <p className="text-xs text-ink-500">{t.disclaimer}</p>
      </div>
    </div>
  );
}
