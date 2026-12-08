import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getIrDeclaration, type IrDetail } from "@/lib/declarations";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { DoneBanner } from "../../declaration-feedback";
import { GenerateButton, PrepareForm } from "../ir-forms";
import { IrState, MissingDeclarant } from "../ir-shared";

type Params = Promise<{ id: string }>;

export default async function IrDeclarationPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.declarations;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll">
      <PayrollTabs dict={dict} locale={locale} active="ir" />
      <Link href={`/${locale}/payroll/ir`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{t.ir.back}</Link>
      <Suspense><DoneBanner texts={t.done} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DeclarationView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function DeclarationView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.declarations;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let decl: IrDetail | null;
  try {
    decl = Number.isInteger(id) && id > 0 ? await getIrDeclaration(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) decl = null;
    else throw e;
  }
  if (!decl) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const sum = (k: "taxable_gross" | "frais_pro" | "social" | "net_taxable" | "ir") => decl.lines.reduce((a, l) => a + l[k], 0);
  const warnings = decl.lines.filter((l) => l.warning).length;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{t.ir.heading.replace("{year}", String(decl.year))}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
              <IrState t={t} state={decl.state} />
              {warnings > 0 && <Badge tone="warning">{t.warnings.replace("{n}", String(warnings))}</Badge>}
              {decl.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              {decl.tax_id && <span>IF <bdi dir="ltr" className="tabular-nums">{decl.tax_id}</bdi></span>}
              <span>· {t.deadline.replace("{date}", formatDate(decl.deadline, locale))}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <PrepareForm t={t} locale={locale} years={[decl.year]} selected={decl.year} label={t.ir.recompute} variant="secondary" hideYear />
            {decl.lines.length > 0 && (
              <GenerateButton t={t} locale={locale} id={decl.id} label={decl.has_file ? t.generateAgain : t.generate} />
            )}
          </div>
        </div>
        <dl className="grid gap-4 sm:grid-cols-3">
          {([[t.employees, decl.employee_count], [t.ir.taxable, money(decl.total_taxable)], [t.ir.withheld, money(decl.total_ir)]] as const).map(([label, value]) => (
            <div key={label} className="rounded-xl bg-sand-50 px-4 py-3">
              <dt className="text-xs text-ink-500">{label}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {decl.has_file && decl.source === "odoo" && (
          <p className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">
            <a href={`/${locale}/payroll/ir/${decl.id}/file`} className="font-semibold underline"><bdi dir="ltr">{decl.filename}</bdi></a>
            <span>{t.ir.fileHelp}</span>
          </p>
        )}
      </Card>

      <MissingDeclarant t={t} locale={locale} missing={decl.missing} />

      <Card className="p-0">
        <h2 className="px-5 pt-5 font-semibold">{t.ir.linesTitle.replace("{n}", String(decl.lines.length))}</h2>
        <p className="px-5 pb-3 text-xs text-ink-500">{t.ir.linesHelp}</p>
        {decl.lines.length === 0 ? <p className="px-5 pb-8 text-center text-sm text-ink-500">{t.ir.noLines}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-y border-sand-200">
                  <th className="px-4 py-2.5 text-start font-medium">{t.employee}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t.ir.payslips}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t.ir.taxable}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t.ir.fraisPro}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t.ir.social}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t.ir.netTaxable}</th>
                  <th className="px-4 py-2.5 text-end font-medium">{t.ir.withheld}</th>
                </tr>
              </thead>
              <tbody>
                {decl.lines.map((l) => (
                  <tr key={l.id} className="border-b border-sand-200 align-top">
                    <td className="px-4 py-2.5">
                      <bdi className="font-medium">{l.employee}</bdi>
                      <span className="block text-xs text-ink-500" dir="ltr">{[l.cin && `CIN ${l.cin}`, l.cnss_number && `CNSS ${l.cnss_number}`].filter(Boolean).join(" · ")}</span>
                      {l.warning && <span className="mt-1 block text-xs text-warning-700">{t.ir.lineWarning.replace("{fields}", l.warning)}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-end tabular-nums">{l.payslips}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{money(l.taxable_gross)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{money(l.frais_pro)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{money(l.social)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{money(l.net_taxable)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end font-semibold tabular-nums">{money(l.ir)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="px-4 py-2.5">{t.total}</td>
                  <td />
                  {(["taxable_gross", "frais_pro", "social", "net_taxable", "ir"] as const).map((k) => (
                    <td key={k} className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{money(sum(k))}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-ink-500">{t.ir.disclaimer}</p>
    </div>
  );
}
