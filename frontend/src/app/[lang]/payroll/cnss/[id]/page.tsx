import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getCnssDeclaration, type CnssDetail } from "@/lib/declarations";
import { monthOf } from "@/lib/declarations-query";
import { formatDate, formatMAD } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { monthLabel } from "@/lib/payroll-query";
import { requireSession } from "@/lib/session";
import { DoneBanner } from "../../declaration-feedback";
import { CnssButton, EntrantForm } from "../cnss-forms";
import { CnssState } from "../cnss-shared";

type Params = Promise<{ id: string }>;

export default async function CnssDeclarationPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.declarations;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll">
      <PayrollTabs dict={dict} locale={locale} active="cnss" />
      <Link href={`/${locale}/payroll/cnss`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{t.cnss.back}</Link>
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
  let decl: CnssDetail | null;
  try {
    decl = Number.isInteger(id) && id > 0 ? await getCnssDeclaration(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) decl = null;
    else throw e;
  }
  if (!decl) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const m = monthOf(decl.month);
  const entrants = decl.lines.filter((l) => l.kind === "entrant");
  const existing = decl.lines.filter((l) => l.kind === "existing");
  const totals: [string, React.ReactNode][] = [
    [t.employees, decl.employee_count],
    [t.cnss.days, decl.total_days],
    [t.cnss.gross, money(decl.total_gross)],
    [t.cnss.capped, money(decl.total_capped)],
  ];

  const table = (lines: CnssDetail["lines"], entrant: boolean) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-ink-500">
          <tr className="border-y border-sand-200">
            <th className="px-4 py-2.5 text-start font-medium">{t.employee}</th>
            <th className="px-4 py-2.5 text-start font-medium">{entrant ? t.cnss.latinNameCin : t.cnss.number}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t.cnss.days}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t.cnss.gross}</th>
            <th className="px-4 py-2.5 text-end font-medium">{t.cnss.capped}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-sand-200 align-top last:border-0">
              <td className="px-4 py-2.5">
                <bdi className="font-medium">{l.employee || l.cnss_name}</bdi>
                {!entrant && l.employee && <span className="block text-xs text-ink-500" dir="ltr">{l.cnss_name}</span>}
                {l.warning && <span className="mt-1 block text-xs text-warning-700">{l.warning}</span>}
              </td>
              <td className="px-4 py-2.5">
                {entrant ? (
                  <EntrantForm t={t} locale={locale} id={decl.id} line={l.id} name={l.cnss_name} cin={l.cin} />
                ) : <span className="tabular-nums" dir="ltr">{l.cnss_number}</span>}
              </td>
              <td className="px-4 py-2.5 text-end tabular-nums">{l.days}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-end tabular-nums">{money(l.gross)}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-end font-semibold tabular-nums">{money(l.capped)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold capitalize">{t.cnss.heading.replace("{month}", m ? monthLabel(m, locale) : "—")}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
              <CnssState t={t} row={decl} />
              {decl.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              <span>{t.cnss.affiliate} <bdi dir="ltr" className="tabular-nums">{decl.affiliate}</bdi></span>
              {decl.deadline && <span>· {t.deadline.replace("{date}", formatDate(decl.deadline, locale))}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <CnssButton t={t} locale={locale} id={decl.id} kind="reload" label={t.cnss.reload} variant="secondary" />
            <CnssButton t={t} locale={locale} id={decl.id} kind="generate" label={decl.has_file ? t.generateAgain : t.generate} />
          </div>
        </div>
        <dl className="grid gap-4 sm:grid-cols-4">
          {totals.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-sand-50 px-4 py-3">
              <dt className="text-xs text-ink-500">{label}</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {decl.has_file && decl.source === "odoo" && (
          <p className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">
            <a href={`/${locale}/payroll/cnss/${decl.id}/file`} className="font-semibold underline"><bdi dir="ltr">{decl.filename}</bdi></a>
            <span>{t.cnss.fileHelp}</span>
          </p>
        )}
      </Card>

      {entrants.length > 0 && (
        <Card className="p-0">
          <h2 className="px-5 pt-5 font-semibold">{t.cnss.entrantsTitle.replace("{n}", String(entrants.length))}</h2>
          <p className="px-5 pb-3 text-xs text-ink-500">{t.cnss.entrantsHelp}</p>
          {table(entrants, true)}
        </Card>
      )}

      <Card className="p-0">
        <h2 className="px-5 pt-5 font-semibold">{t.cnss.existingTitle.replace("{n}", String(existing.length))}</h2>
        <p className="px-5 pb-3 text-xs text-ink-500">{t.cnss.existingHelp}</p>
        {existing.length === 0 ? <p className="px-5 pb-8 text-center text-sm text-ink-500">{t.cnss.noExisting}</p> : table(existing, false)}
      </Card>
      <p className="text-xs text-ink-500">{t.cnss.disclaimer}</p>
    </div>
  );
}
