import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card, inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolCheques, type ChequeFilter } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { ChequeBadge, ChequesNav } from "./common";
import { DepositForm } from "./forms";

const FILTERS: ChequeFilter[] = ["due", "portfolio", "deposited", "bounced", "all"];

export default async function ChequesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.cheques;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cheques">
      <SchoolTabs dict={dict} locale={locale} active="cheques" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{k.title}</h1>
          <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
        </div>
        <Link href={`/${locale}/school/cheques/new`} className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">{k.new}</Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.cheques;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const status = FILTERS.includes(str(sp.status) as ChequeFilter) ? (str(sp.status) as ChequeFilter) : "due";
  const q = str(sp.q).slice(0, 64);
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolCheques(locale, key, status, null, q));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, d.currency, locale)}</bdi>;
  const c = d.counts;
  const tiles: [string, number, number, string, string][] = [
    [k.tiles.due, c.due, c.due_amount, c.due ? "text-success-700" : "", "due"],
    [k.tiles.week, c.week, c.week_amount, "", "due"],
    [k.tiles.portfolio, c.portfolio, c.portfolio_amount, "", "portfolio"],
    [k.tiles.bounced, c.bounced, c.bounced_amount, c.bounced ? "text-danger-700" : "", "bounced"],
  ];
  return (
    <div className="flex flex-col gap-5">
      <ChequesNav dict={dict} locale={locale} active={status} />
      <DoneNote t={t} done={sp.done} extra={str(sp.n) && sp.done === "chequesSaved" ? <> ({str(sp.n)})</> : undefined} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, n, amount, tone, href]) => (
          <Link key={label} href={`/${locale}/school/cheques${href === "due" ? "" : `?status=${href}`}`} className="rounded-card bg-white p-4 shadow-sm ring-1 ring-sand-200 hover:ring-brand-300">
            <p className={`text-2xl font-bold tabular-nums ${tone}`}>{n}</p>
            <p className="text-xs text-ink-500">{label}</p>
            <p className="mt-1 text-sm tabular-nums">{money(amount)}</p>
          </Link>
        ))}
      </div>
      {status === "due" ? (
        <Card>
          <h2 className="mb-1 font-semibold">{k.depositTitle}</h2>
          <p className="mb-3 text-xs text-ink-500">{k.depositHelp}</p>
          {d.cheques.length === 0 ? <p className="text-sm text-ink-500">{k.nothingDue}</p>
            : d.journals.length === 0 ? <p className="text-sm text-warning-700">{k.noBank}</p>
            : <DepositForm t={t} locale={locale} cheques={d.cheques} journals={d.journals} today={d.today} currency={d.currency} />}
        </Card>
      ) : (
        <Card>
          <form className="mb-3 flex gap-2" role="search">
            <input type="hidden" name="status" value={status} />
            <input name="q" defaultValue={q} placeholder={k.search} aria-label={k.search} className={`${inputClass} max-w-sm`} />
          </form>
          {d.cheques.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
            <ul className="divide-y divide-sand-100">
              {d.cheques.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
                  <span className="min-w-0">
                    <Link href={`/${locale}/school/cheques/${x.id}`} className="font-medium hover:underline">{x.guardian}</Link>
                    <span className="block text-xs text-ink-500">{x.bank} · <bdi dir="ltr">{x.number}</bdi> · {k.dated.replace("{date}", formatDate(x.due_date, locale))}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">{money(x.amount)}</span>
                    <ChequeBadge dict={dict} cheque={x} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <p className="max-w-3xl text-xs text-ink-500">{k.legal}</p>
    </div>
  );
}
