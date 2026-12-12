import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getObsCategories } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { ObsCategoryForm } from "../forms";

export default async function ObsSettingsPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.school;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/observations/settings">
      <SchoolTabs dict={dict} locale={locale} active="observations" />
      <Link href={`/${locale}/school/observations`} className="text-sm text-brand-700 hover:underline"><span className="inline-block rtl:rotate-180">←</span> {t.observations.title}</Link>
      <h1 className="mt-2 text-2xl font-bold">{t.observations.settings}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{t.observations.settingsIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getObsCategories(locale, key));
  if ("denied" in res) return res.denied;
  if (!res.data.manager) return <Card><p className="text-sm text-ink-500">{t.observations.directorOnly}</p></Card>;
  return (
    <div className="flex flex-col gap-4">
      <DoneNote t={t} done={sp.done} />
      {res.data.categories.map((c) => (
        <Card key={c.id} className={c.active ? "" : "opacity-70"}>
          <h2 className="mb-3 font-semibold"><span aria-hidden>{c.icon}</span> {c.name}</h2>
          <ObsCategoryForm t={t} locale={locale} category={c} />
        </Card>
      ))}
      <Card>
        <h2 className="mb-3 font-semibold">{t.observations.newKind}</h2>
        <ObsCategoryForm t={t} locale={locale} />
      </Card>
    </div>
  );
}
