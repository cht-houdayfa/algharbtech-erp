import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatHours } from "@/lib/school-query";
import { odooConfigured } from "@/lib/odoo";
import { getCoverReport } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../../common";
import { MonthNav } from "../common";

export default async function CoverReportPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.absences;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/absences/report">
      <SchoolTabs dict={dict} locale={locale} active="absences" />
      <Link href={`/${locale}/school/absences`} className="text-sm text-ink-500 hover:underline">{k.back}</Link>
      <h1 className="mt-2 text-2xl font-bold">{k.reportTitle}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.reportIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.absences;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const month = /^\d{4}-\d{2}$/.test(str(sp.month)) ? str(sp.month) : "";
  const res = await guarded(locale, t.noAccess, () => getCoverReport(locale, key, month));
  if ("denied" in res) return res.denied;
  const r = res.data;
  const h = (n: number) => (n ? formatHours(n) : "—");
  const cols = [k.cols.days, k.cols.missed, k.cols.covered, k.cols.study, k.cols.cancelled, k.cols.open, k.cols.given];
  return (
    <div className="flex flex-col gap-4">
      <MonthNav locale={locale} month={r.month} href={(m) => `/${locale}/school/absences/report?month=${m}`} />
      {r.rows.length === 0 ? <Card><p className="text-sm text-ink-500">{k.none}</p></Card> : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-sand-50 text-xs text-ink-500">
              <tr>
                <th className="px-4 py-2 text-start font-semibold">{k.teacher}</th>
                {cols.map((c) => <th key={c} className="px-3 py-2 text-end font-semibold">{c}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-100">
              {r.rows.map((row) => (
                <tr key={row.teacher_id}>
                  <td className="px-4 py-2 font-semibold"><bdi>{row.teacher_name}</bdi></td>
                  <td className="px-3 py-2 text-end tabular-nums">{row.days || "—"}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{h(row.missed)}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{h(row.covered)}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{h(row.study)}</td>
                  <td className="px-3 py-2 text-end tabular-nums text-danger-700">{h(row.cancelled)}</td>
                  <td className="px-3 py-2 text-end tabular-nums text-warning-700">{h(row.open)}</td>
                  <td className="px-3 py-2 text-end tabular-nums font-semibold">{row.given ? `${formatHours(row.given)} (${row.given_count})` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
