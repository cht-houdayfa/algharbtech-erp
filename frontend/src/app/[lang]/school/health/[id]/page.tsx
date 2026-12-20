import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getHealth } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { saveHealth } from "../../actions";
import { DoneNote, guarded, NeedOdoo, type Search } from "../../common";
import { HealthAlerts, HealthForm } from "../form";

type Params = Promise<{ lang: string; id: string }>;

export default async function HealthRecordPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/health">
      <SchoolTabs dict={dict} locale={locale} active="health" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.health;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { key } = await requireSession(locale);
  const res = await guarded(locale, t.noAccess, () => getHealth(locale, key, Number(id)));
  if ("denied" in res) return res.denied;
  const r = res.data;
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <Link href={`/${locale}/school/health`} className="text-sm text-ink-500 hover:underline">← {k.title}</Link>
      <div>
        <h1 className="text-2xl font-bold"><bdi>{r.name}</bdi></h1>
        <p className="mt-1 text-sm text-ink-500">
          <bdi>{r.class_name}</bdi>{r.guardian_name && <> · {k.guardian}: <bdi>{r.guardian_name}</bdi></>}{r.guardian_phone && <> · <a href={`tel:${r.guardian_phone}`} dir="ltr" className="underline">{r.guardian_phone}</a></>}
        </p>
        <div className="mt-2"><HealthAlerts alerts={r.alerts} severe={r.severe} /></div>
      </div>
      <DoneNote t={t} done={sp.done} />
      <Card>
        <p className="mb-4 text-xs text-ink-500">
          {r.confirmed ? k.confirmedOn.replace("{date}", r.confirmed_on ?? "") : k.notConfirmedYet}
          {r.updated_on && <> · {k.updatedBy.replace("{name}", r.updated_by ?? "").replace("{date}", r.updated_on)}</>}
        </p>
        <HealthForm dict={dict} locale={locale} record={r} action={saveHealth} />
      </Card>
    </div>
  );
}
