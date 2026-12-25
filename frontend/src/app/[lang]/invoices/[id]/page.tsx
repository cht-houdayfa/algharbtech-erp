import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { CreatedBanner } from "../../created-banner";
import { InvoiceView, type Params } from "./invoice-view";

export default async function InvoicePage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="invoices" path="/invoices">
      <Link href={`/${locale}/invoices`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.invoices.back}</Link>
      <Suspense>
        <CreatedBanner template={dict.dashboard.created} />
        <CreatedBanner template={dict.invoices.validated} param="validated" />
        <CreatedBanner template={dict.invoices.paid} param="paid" />
        <CreatedBanner template={dict.credit.done} param="credited" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <InvoiceView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

