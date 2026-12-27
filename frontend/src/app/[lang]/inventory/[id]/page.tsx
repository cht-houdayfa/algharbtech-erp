import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Badge, Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale, type Dictionary } from "@/i18n/dictionaries";
import { formatDate as formatDay, formatMAD, formatQty } from "@/lib/format";
import { OdooError, odooConfigured } from "@/lib/odoo";
import { requireSession } from "@/lib/session";
import { getStockProduct, listShelves } from "@/lib/stock";
import { CreatedBanner } from "../../created-banner";
import { StockBadge } from "../stock-badge";
import { LotBadge } from "../lot-badge";
import { ProductPhoto } from "./product-photo";
import { AdjustForm, DetailsForm, LotCountForm, MinimumForm } from "./stock-actions";

type Params = Promise<{ id: string }>;

export default async function StockProductPage({ params }: { params: Params }) {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="inventory" path="/inventory">
      <Link href={`/${locale}/inventory`} className="mb-4 inline-block text-sm text-brand-700 hover:underline">{dict.stock.back}</Link>
      <Suspense>
        <CreatedBanner template={dict.stock.created} />
        <CreatedBanner template={dict.stock.adjusted} param="adjusted" />
        <CreatedBanner template={dict.stock.adjusted} param="minimum" />
        <CreatedBanner template={dict.stock.detailsSaved} param="saved" />
      </Suspense>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-card bg-sand-100" />}>
        <ProductView dict={dict} locale={locale} params={params} />
      </Suspense>
    </Shell>
  );
}

async function ProductView({ dict, locale, params }: { dict: Dictionary; locale: Locale; params: Params }) {
  await connection();
  const t = dict.stock;
  const id = Number((await params).id);
  const session = odooConfigured() ? await requireSession(locale) : null;
  let p;
  try {
    p = Number.isInteger(id) && id > 0 ? await getStockProduct(locale, session?.key ?? null, id) : null;
  } catch (e) {
    if (e instanceof OdooError && e.status === 401) redirect(`/${locale}/login`);
    if (e instanceof OdooError && e.status === 403) p = null;
    else throw e;
  }
  if (!p) return <Card><p className="py-6 text-center text-sm text-ink-500">{t.notFound}</p></Card>;

  const shelves = await listShelves(locale, session?.key ?? null);
  const qty = (n: number) => <bdi>{formatQty(n, locale)}</bdi>;
  const facts: [string, React.ReactNode][] = [
    [t.columns.qty, <span key="q" className="text-lg font-bold">{qty(p.qty)} {p.uom}</span>],
    [t.columns.forecast, qty(p.forecast)],
    [t.columns.min, p.min_qty ? qty(p.min_qty) : "—"],
    [t.facts.value, <bdi key="v">{formatMAD(p.value, locale)}</bdi>],
    [t.columns.cost, <bdi key="c">{formatMAD(p.cost, locale)}</bdi>],
    [t.columns.price, <bdi key="p">{formatMAD(p.price, locale)}{p.taxes.length ? ` · ${p.taxes.map((x) => `${x}%`).join(", ")}` : ""}</bdi>],
    [t.code, p.code ? <bdi key="code" dir="ltr">{p.code}</bdi> : "—"],
    [t.barcode, p.barcode ? <bdi key="bc" dir="ltr">{p.barcode}</bdi> : "—"],
    [t.facts.category, p.shelf || p.category || "—"],
    [t.lots.trackingLabel, t.lots.tracking[p.tracking]],
    ...(p.use_expiry ? [[t.lots.shelfLife, t.lots.days.replace("{days}", String(p.expiry_days))] as [string, React.ReactNode]] : []),
  ];
  const common = { t, locale, id: p.id, name: p.name, warehouses: p.warehouses.map((w) => ({ id: w.id, name: w.name })), warehouseLabel: dict.warehouses.warehouse };

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="flex flex-col gap-6 xl:col-span-2">
        <Card>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-2xl font-bold">{p.name}</h1>
            <p className="flex gap-2">
              <StockBadge status={p.status} t={t} />
              {p.source === "demo" && <Badge tone="warning">{dict.dashboard.demoData}</Badge>}
            </p>
          </div>
          <div className="mb-6"><ProductPhoto t={t} locale={locale} id={p.id} image={p.image ?? false} /></div>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-ink-500">{k}</dt>
                <dd className="mt-1 font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        {p.warehouses.length > 1 && (
          <Card>
            <h2 className="mb-4 font-semibold">{dict.warehouses.stockByWarehouse}</h2>
            <table className="w-full text-sm">
              <thead className="text-ink-500">
                <tr className="border-b border-sand-200">
                  <th className="py-2 pe-4 text-start font-medium">{dict.warehouses.warehouse}</th>
                  <th className="py-2 pe-4 text-end font-medium">{t.columns.qty}</th>
                  <th className="py-2 text-end font-medium">{t.columns.forecast}</th>
                </tr>
              </thead>
              <tbody>
                {p.warehouses.map((w) => (
                  <tr key={w.id} className="border-b border-sand-100 last:border-0">
                    <td className="py-3 pe-4 font-medium">{w.name} <span className="text-xs font-normal text-ink-500"><bdi dir="ltr">{w.code}</bdi></span></td>
                    <td className={`py-3 pe-4 text-end font-semibold tabular-nums ${w.qty < 0 ? "text-danger-700" : ""}`}>{formatQty(w.qty, locale)}</td>
                    <td className="py-3 text-end tabular-nums text-ink-500">{formatQty(w.forecast, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
        {p.tracking !== "none" && (
          <Card>
            <h2 className="mb-4 font-semibold">{t.lots.title}</h2>
            {p.lots.length === 0 ? (
              <p className="text-sm text-ink-500">{t.lots.empty}</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.lots.lot}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.lots.expiry}</th>
                    <th className="py-2 text-end font-medium">{t.quantity}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.lots.map((l) => (
                    <tr key={l.id} className="border-b border-sand-100 last:border-0">
                      <td className="py-3 pe-4 font-medium"><bdi dir="ltr">{l.name}</bdi></td>
                      <td className="py-3 pe-4">
                        <span className="flex flex-wrap items-center gap-2">
                          {l.expiry ? formatDay(l.expiry.slice(0, 10), locale) : "—"}
                          <LotBadge status={l.status} t={t} />
                        </span>
                      </td>
                      <td className="py-3 text-end font-semibold tabular-nums">{formatQty(l.qty, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        )}
        <Card>
          <h2 className="mb-4 font-semibold">{t.moves}</h2>
          {p.moves.length === 0 ? (
            <p className="text-sm text-ink-500">{t.noMoves}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-ink-500">
                  <tr className="border-b border-sand-200">
                    <th className="py-2 pe-4 text-start font-medium">{t.date}</th>
                    <th className="py-2 pe-4 text-start font-medium">{t.reference}</th>
                    <th className="py-2 text-end font-medium">{t.quantity}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.moves.map((m, i) => (
                    <tr key={i} className="border-b border-sand-100 last:border-0">
                      <td className="py-3 pe-4 text-ink-500">{formatDate(m.date, locale)}</td>
                      <td className="py-3 pe-4">
                        <span className="font-medium">{t.moveKinds[m.kind]}</span>
                        {m.reference && <span className="block text-xs text-ink-500"><bdi>{m.reference}</bdi></span>}
                      </td>
                      <td className={`py-3 text-end font-semibold tabular-nums ${m.qty < 0 ? "text-danger-700" : "text-success-700"}`}>
                        <bdi>{m.qty > 0 ? "+" : ""}{formatQty(m.qty, locale)}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-1 font-semibold">{t.adjustTitle}</h2>
          <p className="mb-4 text-sm text-ink-500">{t.adjustHelp}</p>
          {p.tracking === "none" ? (
            <AdjustForm {...common} value={p.qty} />
          ) : (
            <LotCountForm {...common} useExpiry={p.use_expiry} serial={p.tracking === "serial"} />
          )}
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">{t.detailsTitle}</h2>
          <DetailsForm t={t} scan={dict.scan} locale={locale} product={p} shelves={shelves} />
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">{t.minTitle}</h2>
          <MinimumForm {...common} value={p.min_qty} />
        </Card>
      </div>
    </div>
  );
}

function formatDate(datetime: string, locale: Locale) {
  // Odoo datetimes are UTC "YYYY-MM-DD HH:MM:SS".
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : `${locale}-MA`, {
    dateStyle: "medium", timeStyle: "short", numberingSystem: "latn", timeZone: "Africa/Casablanca",
  }).format(new Date(`${datetime.replace(" ", "T")}Z`));
}
