import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { ManufacturingTabs } from "@/components/manufacturing-tabs";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatMoney, formatQty, formatPercent } from "@/lib/format";
import { getBom } from "@/lib/mrp";
import { margin } from "@/lib/mrp-query";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { BomForm } from "../bom-form";
import { ArchiveForm } from "./archive-form";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function BomPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="manufacturing" path="/manufacturing">
      <ManufacturingTabs dict={dict} locale={locale} active="boms" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  const t = dict.mrp;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let bom;
  try {
    bom = await getBom(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 404) notFound();
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => formatMoney(n, bom.currency, locale);
  const m = margin(bom.price, bom.unit_cost);
  const editing = sp.edit === "1" && bom.can_manage;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/${locale}/manufacturing/boms`} className="text-sm text-brand-700 hover:underline">{t.backBoms}</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{bom.product.name}</h1>
          {bom.code && <span className="text-ink-500" dir="ltr">{bom.code}</span>}
          {!bom.active && <Badge tone="warning">{t.archived}</Badge>}
          <div className="ms-auto flex gap-2">
            {bom.can_manage && !editing && (
              <Link href={`/${locale}/manufacturing/boms/${bom.id}?edit=1`} className="rounded-xl bg-white px-4 py-2 text-sm font-semibold ring-1 ring-sand-200 hover:bg-sand-100">{t.edit}</Link>
            )}
            {bom.active && (
              <Link href={`/${locale}/manufacturing/new?bom=${bom.id}`} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">{t.manufacture}</Link>
            )}
          </div>
        </div>
        <p className="mt-1 text-sm text-ink-500">
          {t.makes} {formatQty(bom.qty, locale)} {bom.uom} · {t.productions.replace("{count}", String(bom.productions)).replace("{open}", String(bom.open_productions))}
        </p>
        {sp.saved === "1" && <p className="mt-3 rounded-xl bg-success-100 px-3 py-2 text-sm font-semibold text-success-700">{t.saved}</p>}
      </div>
      {editing ? (
        <BomForm t={t} invoice={dict.invoice} locale={locale} initial={{
          id: bom.id, product: bom.product, quantity: bom.qty, code: bom.code,
          lines: bom.lines.map((l) => ({ product: l.product, qty: l.qty, unit_cost: l.unit_cost })),
        }} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <h2 className="mb-3 font-semibold">{t.components}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.component}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.componentQty}</th>
                    <th className="py-2 pe-4 text-end font-medium">{t.unitCost}</th>
                    <th className="py-2 text-end font-medium">{t.cost}</th>
                  </tr>
                </thead>
                <tbody>
                  {bom.lines.map((l) => (
                    <tr key={l.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-3 pe-4">{l.product.name}{l.product.code && <span className="block text-xs text-ink-500" dir="ltr">{l.product.code}</span>}</td>
                      <td className="py-3 pe-4 text-end tabular-nums">{formatQty(l.qty, locale)} {l.uom}</td>
                      <td className="py-3 pe-4 text-end tabular-nums">{money(l.unit_cost)}</td>
                      <td className="py-3 text-end tabular-nums">{money(l.cost)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-sand-200 font-semibold">
                    <td className="py-3" colSpan={3}>{t.totalCost}</td>
                    <td className="py-3 text-end tabular-nums">{money(bom.total_cost)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
          <div className="flex flex-col gap-6">
            <Card>
              <dl className="flex flex-col gap-2 text-sm">
                <div className="flex justify-between font-semibold"><dt>{t.unitCost}</dt><dd className="tabular-nums">{money(bom.unit_cost)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-500">{t.price}</dt><dd className="tabular-nums">{bom.price ? money(bom.price) : "—"}</dd></div>
                <div className={`flex justify-between ${m.amount < 0 ? "text-danger-700" : ""}`}><dt className="text-ink-500">{t.margin}</dt>
                  <dd className="tabular-nums">{m.rate === null ? "—" : `${money(m.amount)} · ${formatPercent(m.rate, locale)}`}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-ink-500">{t.costHelp}</p>
            </Card>
            {bom.can_manage && <ArchiveForm t={t} locale={locale} id={bom.id} active={bom.active} />}
          </div>
        </div>
      )}
    </div>
  );
}
