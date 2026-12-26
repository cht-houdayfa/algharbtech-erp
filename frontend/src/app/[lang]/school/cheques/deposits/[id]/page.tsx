import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolDeposit } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../../common";

type Params = Promise<{ id: string }>;

export default async function DepositPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cheques">
      <SchoolTabs dict={dict} locale={locale} active="cheques" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.cheques;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const id = Number((await params).id);
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolDeposit(locale, key, id));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const money = (n: number) => <bdi>{formatMoney(n, d.currency, locale)}</bdi>;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Link href={`/${locale}/school/cheques/deposits`} className="text-sm text-ink-500 hover:underline">← {k.depositsTitle}</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{k.slip} <bdi>{d.name}</bdi></h1>
        <a href={`/${locale}/school/cheques/deposits/${d.id}/pdf?doc=${locale}`} className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">{k.print}</a>
      </div>
      <DoneNote t={t} done={sp.done} />
      <p className="text-sm text-ink-500"><bdi>{formatDate(d.date, locale)}</bdi> · {d.bank}{d.account && <> · <bdi dir="ltr">{d.account}</bdi></>}{d.deposited_by && <> · {d.deposited_by}</>}</p>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-500">
              <tr className="border-b border-sand-200">
                <th className="py-2 text-start font-medium">{k.bank}</th>
                <th className="py-2 text-start font-medium">{k.number}</th>
                <th className="py-2 text-start font-medium">{k.family}</th>
                <th className="py-2 text-end font-medium">{k.amount}</th>
              </tr>
            </thead>
            <tbody>
              {d.cheques.map((c) => (
                <tr key={c.id} className="border-b border-sand-100 last:border-0">
                  <td className="py-2">{c.bank}</td>
                  <td className="py-2"><Link href={`/${locale}/school/cheques/${c.id}`} className="text-brand-700 hover:underline"><bdi dir="ltr">{c.number}</bdi></Link>
                    {c.state === "bounced" && <span className="ms-2 text-xs font-semibold text-danger-700">{k.states.bounced}</span>}</td>
                  <td className="py-2">{c.drawer || c.guardian}</td>
                  <td className="py-2 text-end tabular-nums">{money(c.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-sand-200 font-semibold">
                <td className="py-2" colSpan={3}>{k.chequeCount.replace("{n}", String(d.count))}</td>
                <td className="py-2 text-end tabular-nums">{money(d.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
