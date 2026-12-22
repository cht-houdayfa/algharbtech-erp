import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { SchoolTabs } from "@/components/school-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { getFamily, getSchoolCheque, listFamilies } from "@/lib/school";
import { requireSession } from "@/lib/session";
import { guarded, NeedOdoo, str, type Search } from "../../common";
import { ChequeForm } from "../forms";

export default async function NewChequePage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="school" path="/school/cheques">
      <SchoolTabs dict={dict} locale={locale} active="cheques" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <View dict={dict} locale={locale} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function View({ dict, locale, searchParams }: { dict: Dictionary; locale: Locale; searchParams: Search }) {
  await connection();
  const t = dict.school;
  const k = t.cheques;
  if (!odooConfigured()) return <NeedOdoo t={t} />;
  const sp = await searchParams;
  const { key } = await requireSession(locale);
  const replacesId = Number(str(sp.replaces)) || 0;
  const res = await guarded(locale, t.noAccess, async () => ({
    families: await listFamilies(locale, key, ""),
    replaces: replacesId ? await getSchoolCheque(locale, key, replacesId) : null,
  }));
  if ("denied" in res) return res.denied;
  const { families, replaces } = res.data;
  const family = replaces?.guardian_id ?? (Number(str(sp.family)) || null);
  const owed = family && !replaces ? ((await getFamily(locale, key, family).catch(() => null))?.owed ?? []) : [];
  const name = families.find((f) => f.id === family)?.name ?? replaces?.guardian;
  const back = family && !replaces ? `/${locale}/school/families/${family}` : `/${locale}/school/cheques?status=portfolio`;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <Link href={back} className="text-sm text-ink-500 hover:underline">← {name ?? k.title}</Link>
      <h1 className="text-2xl font-bold">{replaces ? k.replaceTitle : k.newTitle}</h1>
      {replaces && <p className="text-sm text-ink-500">{k.replaceHelp.replace("{bank}", replaces.bank).replace("{number}", replaces.number)}</p>}
      {name && !replaces && <p className="text-sm text-ink-500">{k.family}: <strong>{name}</strong></p>}
      <Card>
        <ChequeForm t={t} locale={locale} families={families.map((f) => ({ id: f.id, name: f.name }))} family={family} today={today}
          back={back} replaces={replaces?.id} amount={replaces ? replaces.amount + (replaces.fee_invoice?.total ?? 0) : undefined} owed={owed} />
      </Card>
    </div>
  );
}
