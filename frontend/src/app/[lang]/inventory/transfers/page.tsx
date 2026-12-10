import Link from "next/link";
import { Suspense } from "react";
import { InventoryTabs } from "@/components/inventory-tabs";
import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { OperationsList } from "../operations-list";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const k = dict.operations.kinds.internal;
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory/transfers">
      <InventoryTabs dict={dict} locale={locale} active="transfers" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold">{k.title}</h1>
        <Link href={`/${locale}/inventory/transfers/new`} className="rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          {dict.warehouses.newTransfer}
        </Link>
      </div>
      <p className="mb-6 mt-1 max-w-3xl text-sm text-ink-500">{k.intro}</p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <OperationsList dict={dict} locale={locale} kind="internal" searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}
