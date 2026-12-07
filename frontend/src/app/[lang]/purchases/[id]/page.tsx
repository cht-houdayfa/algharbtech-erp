import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { CreatedBanner } from "../../created-banner";
import { InvoiceView, type Params } from "../../invoices/[id]/invoice-view";

export default async function BillPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases">
      <Link href={`/${locale}/purchases`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.bills.back}</Link>
      <Suspense>
        <CreatedBanner template={dict.dashboard.created} />
        <CreatedBanner template={dict.bills.validated} param="validated" />
        <CreatedBanner template={dict.invoices.paid} param="paid" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <InvoiceView dict={dict} locale={locale} params={params} kind="purchase" />
      </Suspense>
    </Shell>
  );
}
