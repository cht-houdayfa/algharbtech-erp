import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getExams } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo } from "../common";
import { MassarCard } from "./card";

export default async function MassarPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.school.massar;
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/massar">
      <SchoolTabs dict={dict} locale={locale} active="massar" />
      <h1 className="text-2xl font-bold">{k.title}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const t = dict.school;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getExams(locale, key));
  if ("denied" in res) return res.denied;
  return <MassarCard dict={dict} locale={locale} choices={res.data.choices} />;
}
