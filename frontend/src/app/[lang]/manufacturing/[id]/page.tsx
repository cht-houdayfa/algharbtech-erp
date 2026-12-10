import Link from "next/link";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { ManufacturingTabs } from "@/components/manufacturing-tabs";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate, formatMoney, formatQty } from "@/lib/format";
import { getProduction } from "@/lib/mrp";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { ProductionBadge } from "../production-badge";
import { CancelForm, ProduceForm } from "./produce-form";

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ProductionPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="manufacturing" path="/manufacturing">
      <ManufacturingTabs dict={dict} locale={locale} active="orders" />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <Detail dict={dict} locale={locale} params={params} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function Detail({ dict, locale, params, searchParams }: { dict: Dictionary; locale: Locale; params: Params; searchParams: Search }) {
  const t = dict.mrp;
  const d = t.detail;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const sp = await searchParams;
  if (!odooConfigured()) return <Card><p className="text-sm text-ink-500">{t.needOdoo}</p></Card>;
  const session = await requireSession(locale);
  let mo;
  try {
    mo = await getProduction(locale, session.key, id);
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 404) notFound();
    if (e instanceof OdooError && (e.status === 403 || /access/i.test(e.message))) {
      return <Card className="bg-warning-100 ring-warning-100"><p className="text-sm text-warning-700">{t.noAccess}</p></Card>;
    }
    throw e;
  }
  const money = (n: number) => formatMoney(n, mo.currency, locale);
  const done = mo.state === "done";
  const tracked = mo.components.some((c) => c.product.tracking !== "none");
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={`/${locale}/manufacturing`} className="text-sm text-brand-700 hover:underline">{t.backOrders}</Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold"><bdi>{mo.name}</bdi></h1>
          <ProductionBadge t={t} status={mo.status} />
        </div>
        <p className="mt-1 text-sm text-ink-500">
          <bdi>{formatQty(mo.qty, locale)} {mo.uom}</bdi> · <bdi>{mo.product.name}</bdi>
          {mo.bom && <> · <Link href={`/${locale}/manufacturing/boms/${mo.bom.id}`} className="text-brand-700 hover:underline">{d.from.replace("{bom}", "")}<bdi>{mo.bom.name}</bdi></Link></>}
          {mo.warehouse && <> · <bdi>{mo.warehouse}</bdi></>}{mo.origin && <> · <bdi>{mo.origin}</bdi></>}
          {mo.date && <> · <bdi>{formatDate(mo.date.slice(0, 10), locale)}</bdi></>}
        </p>
        {sp.produced === "1" && done && <p className="mt-3 rounded-xl bg-success-100 px-3 py-2 text-sm font-semibold text-success-700">{t.produce.done}</p>}
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card>
            <h2 className="mb-3 font-semibold">{d.componentsTitle}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.component}</th>
                    <th className="py-2 pe-4 text-end font-medium">{done ? d.consumed : d.needed}</th>
                    {!done && <th className="py-2 pe-4 text-end font-medium">{d.available}</th>}
                    <th className="py-2 text-start font-medium">{d.lots}</th>
                  </tr>
                </thead>
                <tbody>
                  {mo.components.map((c) => (
                    <tr key={c.move_id} className="border-b border-sand-100 align-top last:border-0">
                      <td className="py-3 pe-4">{c.product.name}{c.product.code && <span className="block text-xs text-ink-500" dir="ltr">{c.product.code}</span>}</td>
                      <td className="py-3 pe-4 text-end tabular-nums">{formatQty(done ? c.consumed : c.needed, locale)} {c.uom}</td>
                      {!done && (
                        <td className="py-3 pe-4 text-end tabular-nums">
                          {c.available === null ? "—" : formatQty(c.available, locale)}
                          {c.short > 0 && <span className="block text-xs font-semibold text-danger-700">{d.short} {formatQty(c.short, locale)}</span>}
                        </td>
                      )}
                      <td className="py-3 text-xs text-ink-500" dir="ltr">
                        {done
                          ? c.lots.map((l) => `${l.name} (${formatQty(l.qty, locale)})`).join(", ") || "—"
                          : c.available_lots.filter((l) => !l.expired).slice(0, 3).map((l) => `${l.name} · ${formatQty(l.qty, locale)}${l.expiry ? ` · ${formatDate(l.expiry.slice(0, 10), locale)}` : ""}`).join(" | ") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!done && tracked && <p className="mt-3 text-xs text-ink-500">{d.fefo}</p>}
          </Card>
          {mo.related.length > 0 && (
            <Card>
              <h2 className="mb-2 font-semibold">{d.related}</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {mo.related.map((r) => (
                  <li key={r.id} className="flex items-center gap-3">
                    <Link href={`/${locale}/manufacturing/${r.id}`} className="font-medium text-brand-700 hover:underline"><bdi>{r.name}</bdi></Link>
                    <ProductionBadge t={t} status={r.state} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <h2 className="mb-3 font-semibold">{done ? d.actualCost : d.estimated}</h2>
            <dl className="flex flex-col gap-2 text-sm">
              {done && mo.cost !== false ? (
                <>
                  <div className="flex justify-between"><dt className="text-ink-500">{d.made.replace("{qty}", `${formatQty(mo.produced, locale)} ${mo.uom}`)}</dt><dd className="tabular-nums">{money(mo.cost)}</dd></div>
                  <div className="flex justify-between font-semibold"><dt>{d.actualUnit}</dt><dd className="tabular-nums">{money(mo.unit_cost || 0)}</dd></div>
                </>
              ) : (
                <>
                  <div className="flex justify-between"><dt className="text-ink-500">{d.forQty.replace("{qty}", `${formatQty(mo.qty, locale)} ${mo.uom}`)}</dt><dd className="tabular-nums">{money(mo.estimated_cost)}</dd></div>
                  <div className="flex justify-between font-semibold"><dt>{d.estimatedUnit}</dt><dd className="tabular-nums">{money(mo.estimated_unit_cost)}</dd></div>
                </>
              )}
              {mo.extra_cost > 0 && <div className="flex justify-between"><dt className="text-ink-500">{d.extraCost}</dt><dd className="tabular-nums">{money(mo.extra_cost)}</dd></div>}
              {done && mo.lot_details.length > 0 && (
                <div className="flex justify-between gap-3"><dt className="text-ink-500">{d.lotMade}</dt>
                  <dd className="flex flex-col text-end">{mo.lot_details.map((l) => <span key={l.name}><bdi dir="ltr">{l.name}</bdi>{l.expiry && <> · <bdi>{formatDate(l.expiry.slice(0, 10), locale)}</bdi></>}</span>)}</dd></div>
              )}
            </dl>
          </Card>
          {mo.can_produce && <ProduceForm t={t} locale={locale} mo={{ id: mo.id, qty: mo.qty, uom: mo.uom, tracking: mo.tracking, use_expiry: mo.use_expiry }} />}
          {mo.can_produce && <CancelForm t={t} locale={locale} id={mo.id} />}
        </div>
      </div>
    </div>
  );
}
