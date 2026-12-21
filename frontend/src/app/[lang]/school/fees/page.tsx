import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { getSchoolFees } from "@/lib/school";
import { formatDate } from "@/lib/format";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../common";
import { ContractsNav, YearLinks } from "../contracts/common";
import { FeesForm, PublishFeesForm } from "../contracts/forms";

export default async function Page({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.contracts;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/fees">
      <SchoolTabs dict={dict} locale={locale} active="contracts" />
      <h1 className="text-2xl font-bold">{k.feesTitle}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.feesIntro}</p>
      <ContractsNav dict={dict} locale={locale} active="fees" />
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
  const res = await guarded(locale, t.noAccess, () => getSchoolFees(locale, key, Number(str(sp.year)) || undefined));
  if ("denied" in res) return res.denied;
  const d = res.data;
  return (
    <div className="flex flex-col gap-4">
      <DoneNote t={t} done={sp.done} />
      <YearLinks years={d.years} current={d.year.id} base={`/${locale}/school/fees`} />
      {d.year.started && <p className="rounded-xl bg-warning-100 px-4 py-2.5 text-sm text-warning-700">{k.startedNote.replace("{year}", d.year.name)}</p>}
      <Card>
        {d.previous && <p className="mb-3 text-xs text-ink-500">{k.comparedTo.replace("{year}", d.previous)}</p>}
        <FeesForm key={JSON.stringify(d.levels)} t={t} locale={locale} data={d} />
      </Card>
      <Card>
        <h2 className="mb-1 font-semibold">{k.publishTitle}</h2>
        <p className="mb-3 text-sm text-ink-500">{d.published_on ? k.publishedOn.replace("{date}", formatDate(d.published_on, locale)) : k.publishHelp}</p>
        {d.manager && <PublishFeesForm t={t} locale={locale} year={d.year.id} />}
      </Card>
    </div>
  );
}
