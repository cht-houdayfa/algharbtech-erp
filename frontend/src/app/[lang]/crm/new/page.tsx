import { Suspense } from "react";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { OpportunityForm } from "./opportunity-form";

export default async function NewOpportunityPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="crm" path="/crm/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.crm.newTitle}</h1>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <DatedForm dict={dict} locale={locale} />
      </Suspense>
    </Shell>
  );
}

async function DatedForm({ dict, locale }: { dict: Dictionary; locale: Locale }) {
  await connection();
  if (odooConfigured()) await requireSession(locale);
  const deadline = new Date();
  deadline.setUTCDate(deadline.getUTCDate() + 30);
  return <OpportunityForm t={dict.crm} locale={locale} deadline={deadline.toISOString().slice(0, 10)} />;
}
