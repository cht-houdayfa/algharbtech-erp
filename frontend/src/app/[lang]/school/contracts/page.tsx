import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { formatDate, formatDateTime } from "@/lib/format";
import { getSchoolContracts } from "@/lib/school";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { ContractBadge, ContractsNav, YearLinks } from "./common";
import { IssueContractsButton } from "./forms";

export default async function ContractsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.contracts;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/contracts">
      <SchoolTabs dict={dict} locale={locale} active="contracts" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <ContractsNav dict={dict} locale={locale} active="contracts" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.contracts;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolContracts(locale, key, Number(str(sp.year)) || undefined));
  if ("denied" in res) return res.denied;
  const d = res.data;
  const stats: [string, number, string][] = [[k.signedCount, d.counts.signed, "text-success-700"], [k.sentCount, d.counts.sent, "text-warning-700"], [k.missingCount, d.counts.missing, ""]];
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} extra={str(sp.n) && sp.done === "contractsIssued" ? <> ({str(sp.n)})</> : undefined} />
      <YearLinks years={d.years} current={d.year.id} base={`/${locale}/school/contracts`} />
      <div className="grid grid-cols-3 gap-3">
        {stats.map(([label, n, tone]) => (
          <Card key={label}><p className={`text-2xl font-bold tabular-nums ${tone}`}>{n}<span className="text-sm font-normal text-ink-500"> / {d.counts.pupils}</span></p><p className="text-xs text-ink-500">{label}</p></Card>
        ))}
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-xl text-sm text-ink-500">{k.issueHelp}</p>
          <IssueContractsButton t={t} locale={locale} year={d.year.id} label={k.issue} />
        </div>
        {d.pupils.length === 0 ? <p className="text-sm text-ink-500">{k.none}</p> : (
          <ul className="divide-y divide-sand-100">
            {d.pupils.map((p) => (
              <li key={p.student_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex min-w-0 flex-col">
                  {p.contract ? <Link href={`/${locale}/school/contracts/${p.contract.id}`} className="font-medium hover:underline"><bdi>{p.name}</bdi></Link>
                    : <span className="font-medium"><bdi>{p.name}</bdi></span>}
                  <span className="text-xs text-ink-500"><bdi>{p.class_name}</bdi> · {p.guardian}{!p.guardian_portal && <> · {k.noPortal}</>}</span>
                </div>
                <div className="flex flex-col items-start gap-1 sm:items-end text-xs text-ink-500">
                  <ContractBadge dict={dict} state={p.contract?.state ?? null} />
                  {p.contract?.signed_on && <span><bdi>{p.contract.sign_method === "paper" ? formatDate(p.contract.signed_on, locale) : formatDateTime(p.contract.signed_on, locale)}</bdi> · {p.contract.sign_method === "paper" ? k.methods.paper : k.methods.portal}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs text-ink-500">{k.legal}</p>
    </div>
  );
}
