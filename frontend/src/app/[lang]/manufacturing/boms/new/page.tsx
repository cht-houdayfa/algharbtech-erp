import { ManufacturingTabs } from "@/components/manufacturing-tabs";
import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { BomForm } from "../bom-form";

export default async function NewBomPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="manufacturing" path="/manufacturing">
      <ManufacturingTabs dict={dict} locale={locale} active="boms" />
      <h1 className="mb-6 text-2xl font-bold">{dict.mrp.newBom}</h1>
      <BomForm t={dict.mrp} invoice={dict.invoice} locale={locale} initial={{ quantity: 1, code: "", lines: [] }} />
    </Shell>
  );
}
