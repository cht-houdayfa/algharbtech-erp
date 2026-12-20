import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ParentShell } from "@/components/parent-shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getParentHealth } from "@/lib/parent";
import { HealthForm } from "../../../../school/health/form";
import { saveParentHealth } from "../../../actions";
import { load, parentSession } from "../../../common";

type Params = Promise<{ id: string }>;

export default async function ChildHealthPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <ParentShell locale={locale} dict={dict} active="child" path="">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} params={params} />
      </Suspense>
    </ParentShell>
  );
}

async function View({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.parent;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{dict.school.needOdoo}</p></Card>;
  const id = Number((await params).id);
  const { key } = await parentSession(locale);
  const res = await load(locale, t.noAccess, () => getParentHealth(locale, key, id));
  if ("denied" in res) return res.denied;
  const r = res.data;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href={`/${locale}/parent/child/${id}`} className="text-sm text-brand-700 hover:underline"><span className="inline-block rtl:rotate-180">←</span> <bdi>{r.name}</bdi></Link>
      <h1 className="text-2xl font-bold">{dict.school.health.title}</h1>
      <p className="text-sm text-ink-500">{t.health.intro}</p>
      <Card>
        <HealthForm dict={dict} locale={locale} record={r} action={saveParentHealth} family />
      </Card>
    </div>
  );
}
