import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getRemindRun, listFamilies } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../common";
import { RemindForm } from "./remind-form";
import { RemindRunNote } from "./remind-run";

export default async function FamiliesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/families">
      <SchoolTabs dict={dict} locale={locale} active="families" />
      <h1 className="text-2xl font-bold">{t.families.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.families.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <List dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function List({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const q = str(sp.q);
  const owing = sp.owing === "1";
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => Promise.all([listFamilies(locale, key, q), getRemindRun(locale, key)]));
  if ("denied" in res) return res.denied;
  const [families, run] = res.data;
  const rows = owing ? families.filter((r) => r.balance > 0) : families;
  const money = (n: number) => <bdi>{formatMoney(n, "MAD", locale)}</bdi>;
  const base = `/${locale}/school/families`;
  const total = families.reduce((s, r) => s + Math.max(r.balance, 0), 0);
  const overdue = families.filter((r) => r.overdue > 0).length;
  return (
    <>
    {run && <RemindRunNote t={t} run={run} />}
    {overdue > 0 && !(run && run.state === "running") && (
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">{t.remind.overdueFamilies.replace("{n}", String(overdue))} <span className="text-ink-500">{t.remind.help}</span></p>
        <RemindForm t={t} locale={locale} />
      </Card>
    )}
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex w-fit gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {([[false, t.families.all], [true, t.families.owing]] as const).map(([o, label]) => (
            <Link key={label} href={`${base}?${new URLSearchParams({ ...(o ? { owing: "1" } : {}), ...(q ? { q } : {}) })}`} aria-current={o === owing ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${o === owing ? "bg-white font-semibold shadow-sm" : "text-ink-500 hover:text-ink-900"}`}>{label}</Link>
          ))}
        </nav>
        <p className="text-sm text-ink-500">{t.families.totalDue} <span className="font-semibold text-ink-900">{money(total)}</span></p>
        <form action={base} className="flex gap-2">
          {owing && <input type="hidden" name="owing" value="1" />}
          <input name="q" defaultValue={q} placeholder={t.families.search} aria-label={t.families.search} className={`${inputClass} w-64`} />
          <button className="rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.searchButton}</button>
        </form>
      </div>
      {rows.length === 0 ? <p className="py-8 text-center text-sm text-ink-500">{t.families.none}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 text-start font-medium">{t.families.family}</th>
                <th className="py-2 text-start font-medium">{t.families.children}</th>
                <th className="py-2 text-end font-medium">{t.families.balance}</th>
                <th className="py-2 text-end font-medium">{t.families.overdue}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-sand-100 last:border-0">
                  <td className="py-2.5">
                    <Link href={`${base}/${r.id}`} className="font-semibold text-brand-700 hover:underline">{r.name}</Link>
                    {r.phone && <span className="block text-xs text-ink-500" dir="ltr">{r.phone}</span>}
                  </td>
                  <td className="py-2.5">{r.children.map((c) => <span key={c.id} className={`block ${c.state === "left" ? "text-ink-500 line-through" : ""}`}>{c.name}{c.class_name && <span className="text-xs text-ink-500"> · <bdi>{c.class_name}</bdi></span>}</span>)}</td>
                  <td className={`py-2.5 text-end font-semibold tabular-nums ${r.balance > 0 ? "" : "text-success-700"}`}>{money(r.balance)}</td>
                  <td className={`py-2.5 text-end tabular-nums ${r.overdue > 0 ? "text-danger-700" : "text-ink-500"}`}>{r.overdue > 0 ? money(r.overdue) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
    </>
  );
}
