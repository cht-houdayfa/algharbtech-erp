import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getSchoolPlans } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, str, type Search } from "../../common";
import { YearLinks } from "../../contracts/common";
import { ChequesNav } from "../common";
import { PlanSettingsForm } from "../forms";

export default async function PlansPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.plans;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cheques">
      <SchoolTabs dict={dict} locale={locale} active="cheques" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <ChequesNav dict={dict} locale={locale} active="plans" />
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.plans;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getSchoolPlans(locale, key, Number(str(sp.year)) || undefined));
  if ("denied" in res) return res.denied;
  const d = res.data;
  return (
    <div className="flex flex-col gap-5">
      <DoneNote t={t} done={sp.done} />
      <Card>
        <h2 className="mb-1 font-semibold">{k.settingsTitle}</h2>
        <p className="mb-3 text-xs text-ink-500">{k.settingsHelp}</p>
        <PlanSettingsForm t={t} locale={locale} settings={d.settings} manager={d.manager} />
      </Card>
      <Card>
        <h2 className="mb-1 font-semibold">{k.familiesTitle}</h2>
        <p className="mb-3 text-xs text-ink-500">{k.familiesHelp}</p>
        <YearLinks years={d.years} current={d.year.id} base={`/${locale}/school/cheques/plans`} />
        {d.plans.length === 0 ? <p className="text-sm text-ink-500">{k.allMonthly}</p> : (
          <ul className="divide-y divide-sand-100">
            {d.plans.map((p) => (
              <li key={p.guardian_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span><Link href={`/${locale}/school/families/${p.guardian_id}`} className="font-semibold text-brand-700 hover:underline">{p.guardian}</Link>
                  {p.note && <span className="block text-xs text-ink-500">{p.note}</span>}</span>
                <span className="font-medium">{k.frequencies[p.frequency]}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
