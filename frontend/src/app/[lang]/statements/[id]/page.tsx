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
import { getStatement, type StatementDetail, type StatementLine } from "@/lib/statements";
import { DoneBanner, PrepareForm } from "../statements-forms";

type Params = Promise<{ id: string }>;

export default async function StatementPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/statements">
      <AccountingTabs dict={dict} locale={locale} active="statements" />
      <Link href={`/${locale}/statements`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.statements.back}</Link>
      <Suspense><DoneBanner t={dict.statements} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <StatementView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

function rowClass(line: StatementLine) {
  if (line.level === 0) return "bg-sand-50 text-xs font-bold uppercase tracking-wide text-ink-700";
  if (line.level === 2) return "border-t-2 border-sand-300 font-bold";
  return "border-t border-sand-200";
}

async function StatementView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.statements;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let st: StatementDetail | null;
  try {
    st = Number.isInteger(id) && id > 0 ? await getStatement(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) st = null;
    else throw e;
  }
  if (!st) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const amount = (n: number, show = true) => (show ? <bdi>{formatMAD(n, locale)}</bdi> : null);
  const year = String(st.year);
  const previousYear = st.previous_date_to.slice(0, 4);
  const th = "px-4 py-2.5 font-medium";

  const table = (lines: StatementLine[], withGross: boolean) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-ink-500">
          <tr className="border-b border-sand-200">
            <th className={`${th} text-start`}>{t.item}</th>
            {withGross && <><th className={`${th} text-end`}>{t.gross}</th><th className={`${th} text-end`}>{t.amortization}</th></>}
            <th className={`${th} text-end`}>{withGross ? t.netYear.replace("{year}", year) : t.yearCol.replace("{year}", year)}</th>
            <th className={`${th} text-end`}>{withGross ? t.netYear.replace("{year}", previousYear) : t.yearCol.replace("{year}", previousYear)}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key} className={rowClass(l)}>
              <td className={`px-4 py-2 ${l.level === 1 ? "ps-6" : ""}`}>{l.label}</td>
              {withGross && <>
                <td className="whitespace-nowrap px-4 py-2 text-end tabular-nums">{l.level !== 0 && amount(l.gross, l.has_gross)}</td>
                <td className="whitespace-nowrap px-4 py-2 text-end tabular-nums">{l.level !== 0 && amount(l.amortization, l.has_gross)}</td>
              </>}
              <td className="whitespace-nowrap px-4 py-2 text-end tabular-nums">{l.level !== 0 && amount(l.amount)}</td>
              <td className="whitespace-nowrap px-4 py-2 text-end tabular-nums text-ink-500">{l.level !== 0 && amount(l.amount_previous)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{t.yearLabel.replace("{year}", year)}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-500">
              <Badge tone={st.balanced ? "success" : "danger"}>{st.balanced ? t.balanced : t.unbalanced}</Badge>
              {st.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
              <bdi>{st.company}</bdi>
              <span>· {formatDate(st.date_from, locale)} – {formatDate(st.date_to, locale)}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {st.can_edit && (
              <PrepareForm t={t} locale={locale} closings={[{ value: st.date_to, label: "" }]} selected={st.date_to} label={t.recompute} variant="secondary" />
            )}
            {st.source === "odoo" && st.state === "computed" && (
              <a href={`/${locale}/statements/${st.id}/pdf`}
                className="inline-flex items-center rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">{t.pdf}</a>
            )}
          </div>
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-3">
          {([[t.totalAssets, st.total_assets], [t.totalLiabilities, st.total_liabilities], [t.netResult, st.net_result]] as const).map(([label, value]) => (
            <div key={label} className="rounded-xl bg-sand-50 px-4 py-3">
              <dt className="text-xs text-ink-500">{label}</dt>
              <dd className={`mt-1 text-lg font-bold tabular-nums ${value < 0 ? "text-danger-700" : ""}`}>{amount(value)}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {st.unmapped.length > 0 && (
        <div className="rounded-xl bg-warning-100 px-4 py-3 text-sm text-warning-700">
          <p className="font-semibold">{t.unmappedTitle}</p>
          <p className="mt-1" dir="ltr">{st.unmapped.map((u) => `${u.code}: ${formatMAD(u.amount, locale)}`).join(" · ")}</p>
        </div>
      )}

      <Card className="p-0">
        <h2 className="px-5 pb-3 pt-5 font-semibold">{t.assets}</h2>
        {table(st.sections.assets, true)}
      </Card>
      <Card className="p-0">
        <h2 className="px-5 pb-3 pt-5 font-semibold">{t.liabilities}</h2>
        {table(st.sections.liabilities, false)}
      </Card>
      <Card className="p-0">
        <h2 className="px-5 pb-3 pt-5 font-semibold">{t.income}</h2>
        {table(st.sections.income, false)}
      </Card>
      <p className="text-xs text-ink-500">{t.disclaimer}</p>
    </div>
  );
}
