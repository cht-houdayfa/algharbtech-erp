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
import { getStatements } from "@/lib/statements";
import { DoneBanner, PrepareForm } from "./statements-forms";

export default async function StatementsPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/statements">
      <AccountingTabs dict={dict} locale={locale} active="statements" />
      <h1 className="text-2xl font-bold">{dict.statements.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.statements.intro}</p>
      <Suspense><DoneBanner t={dict.statements} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <StatementsView dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function StatementsView({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.statements;
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getStatements(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => <bdi>{formatMAD(n, locale)}</bdi>;
  const closings = data.closings.map((d) => ({ value: d, label: t.closingOn.replace("{date}", formatDate(d, locale)) }));

  return (
    <div className="flex flex-col gap-6">
      {data.can_edit && (
        <Card>
          <h2 className="mb-3 font-semibold">{t.prepareTitle}</h2>
          <PrepareForm t={t} locale={locale} closings={closings} selected={data.suggested} label={t.compute} />
          <p className="mt-2 text-xs text-ink-500">{t.prepareHelp}</p>
        </Card>
      )}
      <Card className="p-0">
        {data.statements.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="px-4 py-3 text-start font-medium">{t.fiscalYear}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.totalAssets}</th>
                  <th className="px-4 py-3 text-end font-medium">{t.netResult}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.computedOn}</th>
                  <th className="px-4 py-3 text-start font-medium">{t.check}</th>
                </tr>
              </thead>
              <tbody>
                {data.statements.map((s) => (
                  <tr key={s.id} className="border-b border-sand-200 last:border-0 hover:bg-sand-50">
                    <td className="px-4 py-3">
                      <Link href={`/${locale}/statements/${s.id}`} className="font-semibold text-brand-700 hover:underline">
                        {t.yearLabel.replace("{year}", String(s.year))}
                      </Link>
                      <span className="block text-xs text-ink-500">{formatDate(s.date_from, locale)} – {formatDate(s.date_to, locale)}</span>
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums">{money(s.total_assets)}</td>
                    <td className={`px-4 py-3 text-end font-semibold tabular-nums ${s.net_result < 0 ? "text-danger-700" : ""}`}>{money(s.net_result)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDate(s.computed_at, locale)}</td>
                    <td className="px-4 py-3">
                      {s.state === "computed"
                        ? <Badge tone={s.balanced ? "success" : "danger"}>{s.balanced ? t.balanced : t.unbalanced}</Badge>
                        : <Badge>{t.draft}</Badge>}
                    </td>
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
