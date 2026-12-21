import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getParentContract, getParentHome } from "@/lib/parent";
import { ContractBadge, ContractView } from "../../../school/contracts/common";
import { load, parentSession } from "../../common";
import { SignContractForm } from "../../papers/forms";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ParentContractPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="papers" path="/papers">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </ParentShell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.parent;
  const k = t.papers;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { key } = await parentSession(locale);
  const res = await load(locale, t.noAccess, () => Promise.all([getParentContract(locale, key, Number(id)), getParentHome(locale, key)]));
  if ("denied" in res) return res.denied;
  const [c, home] = res.data;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href={`/${locale}/parent/papers`} className="text-sm text-brand-700 hover:underline"><span className="inline-block rtl:rotate-180">←</span> {k.title}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{c.child} · <bdi>{c.year}</bdi></h1>
        <ContractBadge dict={dict} state={c.state} />
      </div>
      {sp.done === "signed" && <p role="status" className="rounded-xl bg-success-100 px-4 py-2.5 text-sm text-success-700">{k.signedThanks}</p>}
      <Card><ContractView dict={dict} locale={locale} lang={c.lang} c={c.content} clauses={c.clauses} hash={c.hash}
        signed={c.state === "signed" ? { name: c.signer_name, on: c.signed_on, method: c.sign_method } : null} /></Card>
      <a href={`/${locale}/parent/contract/${c.id}/pdf`} className="w-fit rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{dict.school.contracts.pdf}</a>
      {c.state === "sent" && (
        <Card>
          <h2 className="mb-3 font-semibold">{k.signTitle}</h2>
          <SignContractForm dict={dict} locale={locale} contract={c.id} name={home.name} />
        </Card>
      )}
    </div>
  );
}
