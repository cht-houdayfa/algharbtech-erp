import Link from "next/link";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { InvoiceList, type Search } from "../invoices/invoice-list";
import { PurchaseTabs } from "./purchase-tabs";

export default async function PurchasesPage({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="purchases" path="/purchases">
      <PurchaseTabs dict={dict} locale={locale} active="bills" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{dict.bills.title}</h1>
        <Link href={`/${locale}/purchases/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {dict.bills.newBill}
        </Link>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <InvoiceList dict={dict} locale={locale} searchParams={searchParams} kind="purchase" />
      </Suspense>
    </Shell>
  );
}
