import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import { localeMeta, type Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { getContractTemplate } from "@/lib/school";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { ContractsNav, YearLinks } from "../common";
import { ClausesForm, InsuranceForm } from "../forms";

export default async function Page({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.contracts;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/contracts/clauses">
      <SchoolTabs dict={dict} locale={locale} active="contracts" />
      <h1 className="text-2xl font-bold">{k.clausesTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.clausesIntro}</p>
      <ContractsNav dict={dict} locale={locale} active="clauses" />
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
  const res = await guarded(locale, t.noAccess, () => getContractTemplate(locale, key, Number(str(sp.year)) || undefined));
  if ("denied" in res) return res.denied;
  const d = res.data;
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <DoneNote t={t} done={sp.done} />
      <YearLinks years={d.years} current={d.year.id} base={`/${locale}/school/contracts/clauses`} />
      <p className="rounded-xl bg-sand-100 px-4 py-2.5 text-sm text-ink-700">{k.editingLang.replace("{lang}", localeMeta[locale].label)}</p>
      <Card><ClausesForm key={d.text} t={t} locale={locale} year={d.year.id} text={d.text} insurance={d.insurance} manager={d.manager} /></Card>
      <Card>
        <h2 className="font-semibold">{k.insuranceTitle}</h2>
        <p className="mb-4 mt-1 text-sm text-ink-500">{k.insuranceIntro}</p>
        <InsuranceForm key={JSON.stringify(d.insurance_info)} t={t} locale={locale} year={d.year.id} info={d.insurance_info} currency={d.currency} manager={d.manager} />
      </Card>
    </div>
  );
}
