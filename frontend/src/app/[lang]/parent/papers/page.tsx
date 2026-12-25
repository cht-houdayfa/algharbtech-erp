import Link from "next/link";
import { Fragment, Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDateTime, formatMoney } from "@/lib/format";
import { odooConfigured } from "@/lib/odoo";
import { getParentContracts, getParentDocs, getParentInsurance } from "@/lib/parent";
import { ContractBadge } from "../../school/contracts/common";
import { load, parentSession } from "../common";
import { DocRequestForm } from "./forms";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function PapersPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="papers" path="/papers">
      <h1 className="text-2xl font-bold">{dict.parent.papers.title}</h1>
      <p className="mb-6 mt-1 text-sm text-ink-500">{dict.parent.papers.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  const k = t.papers;
  const s = dict.school.contracts;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const sp = await searchParams;
  const { key } = await parentSession(locale);
  const res = await load(locale, t.noAccess, () => Promise.all([getParentContracts(locale, key), getParentDocs(locale, key), getParentInsurance(locale, key)]));
  if ("denied" in res) return res.denied;
  const [contracts, docs, insurance] = res.data;
  const fees = insurance.children.filter((c) => c.fee > 0);
  return (
    <div className="flex flex-col gap-6">
      {sp.done === "requested" && <p role="status" className="rounded-xl bg-success-100 px-4 py-2.5 text-sm text-success-700">{k.requested}</p>}
      <Card>
        <h2 className="mb-3 font-semibold">{k.contracts}</h2>
        {contracts.length === 0 ? <p className="text-sm text-ink-500">{k.noContract}</p> : (
          <ul className="divide-y divide-sand-100">
            {contracts.map((c) => (
              <li key={c.id}>
                <Link href={`/${locale}/parent/contract/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 hover:bg-sand-50">
                  <span><span className="font-medium">{c.child}</span> · <bdi>{c.year}</bdi></span>
                  <ContractBadge dict={dict} state={c.state} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {(insurance.known || fees.length > 0) && (
        <Card>
          <h2 className="mb-3 font-semibold">{s.insurance}</h2>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
            {insurance.insurer && <><dt className="text-ink-500">{s.insurer}</dt><dd className="font-medium"><bdi>{insurance.insurer}</bdi></dd></>}
            {insurance.premium > 0 && <><dt className="text-ink-500">{s.premium}</dt><dd className="tabular-nums"><bdi>{formatMoney(insurance.premium, insurance.currency, locale)}</bdi></dd></>}
            {fees.map((c) => (
              <Fragment key={c.id}><dt className="text-ink-500">{k.insuranceFee.replace("{name}", c.child).replace("{year}", c.year)}</dt>
                <dd className="tabular-nums"><bdi>{formatMoney(c.fee, insurance.currency, locale)}</bdi></dd></Fragment>
            ))}
            {insurance.cover && <><dt className="text-ink-500">{s.cover}</dt><dd dir="auto" className="whitespace-pre-line">{insurance.cover}</dd></>}
            {insurance.steps && <><dt className="text-ink-500">{s.accidentSteps}</dt><dd dir="auto" className="whitespace-pre-line">{insurance.steps}</dd></>}
          </dl>
          <p className="mt-4 text-xs text-ink-500">{k.insuranceNote}</p>
        </Card>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="mb-1 font-semibold">{k.askTitle}</h2>
          <p className="mb-3 text-xs text-ink-500">{k.askHelp}</p>
          <DocRequestForm dict={dict} locale={locale} kinds={docs.kinds} pupils={docs.children} />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">{k.myRequests}</h2>
          {docs.requests.length === 0 ? <p className="text-sm text-ink-500">{s.noRequests}</p> : (
            <ul className="divide-y divide-sand-100 text-sm">
              {docs.requests.map((r) => (
                <li key={r.id} className="flex flex-col gap-0.5 py-2">
                  <span className="font-medium">{s.docKinds[r.kind]} · {r.child}</span>
                  <span className="text-xs text-ink-500">{s.docStates[r.status]}{r.status === "open" && <> · {k.answerBy.replace("{date}", formatDateTime(r.deadline, locale))}</>}
                    {r.status === "done" && r.done_on && <> · <bdi>{formatDateTime(r.done_on, locale)}</bdi></>}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
