import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { PayrollTabs } from "@/components/payroll-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMAD } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getElements } from "@/lib/payroll";
import { requireSession } from "@/lib/session";
import { guarded } from "../guard";
import { ElementForm, ExtraDoneBanner, SmallAction } from "../more-forms";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ElementsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const x = dict.payrollExtra;
  return (
    <Shell locale={locale} dict={dict} active="payroll" path="/payroll/elements">
      <PayrollTabs dict={dict} locale={locale} active="elements" />
      <h1 className="text-2xl font-bold">{x.elements.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{x.elements.intro}</p>
      <Suspense><ExtraDoneBanner x={x} /></Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <ElementsView dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function ElementsView({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const p = dict.payroll, x = dict.payrollExtra;
  const session = odooConfigured() ? await requireSession(locale) : null;
  const res = await guarded(locale, p.noAccess, () => getElements(locale, session?.key ?? null));
  if ("denied" in res) return res.denied;
  const { rows, source } = res.data;
  const edit = Number((await searchParams).edit);
  const editing = rows.find((r) => r.id === edit);
  const cap = (n: number | null, perDay: boolean) =>
    n === null ? <span className="text-ink-500">{x.elements.noCap}</span>
      : <bdi>{formatMAD(n, locale)}{perDay ? ` ${x.elements.perDay}` : ""}</bdi>;
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        {source === "demo" && <p className="mb-3"><Badge tone="warning">{dict.dashboard.demoData}</Badge></p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-500">
              <tr>
                <th className="py-2 text-start font-medium">{x.elementForm.name}</th>
                <th className="py-2 text-start font-medium">{x.elementForm.kind}</th>
                <th className="py-2 text-end font-medium">{x.elementForm.irCap}</th>
                <th className="py-2 text-end font-medium">{x.elementForm.cnssCap}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="border-t border-sand-200">
                  <td className="py-2.5 font-medium">{e.name}{e.code && <span className="ms-2 text-xs text-ink-500"><bdi dir="ltr">{e.code}</bdi></span>}</td>
                  <td className="py-2.5"><Badge tone={e.kind === "exempt" ? "success" : "neutral"}>{x.kinds[e.kind]}</Badge></td>
                  <td className="py-2.5 text-end tabular-nums">{e.kind === "exempt" ? cap(e.ir_cap, e.per_day) : "—"}</td>
                  <td className="py-2.5 text-end tabular-nums">{e.kind === "exempt" ? cap(e.cnss_cap, e.per_day) : "—"}</td>
                  <td className="py-2.5 ps-3">
                    <div className="flex justify-end gap-2">
                      <Link href={`/${locale}/payroll/elements?edit=${e.id}`} className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 ring-1 ring-sand-200 hover:bg-sand-100">
                        {x.elements.edit}
                      </Link>
                      <SmallAction p={p} locale={locale} kind="archiveElement" hidden={{ element: e.id }} label={x.elements.archive}
                        confirm={x.elements.archiveConfirm} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-xs text-ink-500">{x.elements.validateNote}</p>
      </Card>
      <Card>
        <ElementForm p={p} x={x} locale={locale} element={editing} />
        {editing && <Link href={`/${locale}/payroll/elements`} className="mt-3 inline-block text-sm text-brand-700 hover:underline">{x.elements.cancelEdit}</Link>}
      </Card>
    </div>
  );
}
