import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccountingTabs } from "@/components/accounting-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { getAssetsOverview } from "@/lib/assets";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { NewAssetForm } from "../asset-forms";

export default async function NewAssetPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="accounting" path="/assets/new">
      <AccountingTabs dict={dict} locale={locale} active="assets" />
      <Link href={`/${locale}/assets`} className="text-sm text-brand-700 hover:underline">{dict.assets.back}</Link>
      <h1 className="mt-2 text-2xl font-bold">{dict.assets.newTitle}</h1>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{dict.assets.newIntro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Form dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function Form({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  const session = odooConfigured() ? await requireSession(locale) : null;
  let data;
  try {
    data = await getAssetsOverview(locale, session?.key ?? null);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    throw e;
  }
  if (!data.can_manage) {
    return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{dict.assets.noManage}</p></Card>;
  }
  // Assets brought over usually carry the depreciation booked up to the last closing.
  return (
    <Card className="max-w-3xl">
      <NewAssetForm t={dict.assets} locale={locale} categories={data.categories} defaultOpening={data.closings[0]?.date ?? ""} />
    </Card>
  );
}
